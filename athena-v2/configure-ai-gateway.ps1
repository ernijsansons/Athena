# Cloudflare AI Gateway Configuration Script
# This script creates and configures the AI Gateway for Athena

param(
    [Parameter(Mandatory=$false)]
    [string]$ApiToken,

    [Parameter(Mandatory=$false)]
    [string]$AccountId = "d2897bdebfa128919bd89b265e6a712e",

    [Parameter(Mandatory=$false)]
    [string]$GatewayName = "athena-gateway"
)

# Colors for output
function Write-Success { Write-Host $args -ForegroundColor Green }
function Write-Error { Write-Host $args -ForegroundColor Red }
function Write-Info { Write-Host $args -ForegroundColor Cyan }
function Write-Warning { Write-Host $args -ForegroundColor Yellow }

Write-Info "=================================="
Write-Info "Cloudflare AI Gateway Setup"
Write-Info "=================================="
Write-Host ""

# Step 1: Get API Token
if (-not $ApiToken) {
    Write-Warning "No API token provided. You need to create one first."
    Write-Host ""
    Write-Info "To create an API token:"
    Write-Info "1. Go to: https://dash.cloudflare.com/profile/api-tokens"
    Write-Info "2. Click 'Create Token'"
    Write-Info "3. Use 'Edit Cloudflare Workers' template or create custom with:"
    Write-Info "   - Account | AI Gateway | Edit"
    Write-Info "   - Account | Account Settings | Read"
    Write-Info "4. Copy the token and run this script again:"
    Write-Info "   .\configure-ai-gateway.ps1 -ApiToken 'YOUR_TOKEN_HERE'"
    Write-Host ""

    # Try to open browser
    $response = Read-Host "Would you like to open the API tokens page now? (y/n)"
    if ($response -eq 'y') {
        Start-Process "https://dash.cloudflare.com/profile/api-tokens"
    }

    exit 0
}

Write-Info "Using Account ID: $AccountId"
Write-Info "Gateway Name: $GatewayName"
Write-Host ""

# Step 2: Check if gateway already exists
Write-Info "Step 1: Checking if gateway exists..."
$listUrl = "https://api.cloudflare.com/client/v4/accounts/$AccountId/ai-gateway/gateways"
$headers = @{
    "Authorization" = "Bearer $ApiToken"
    "Content-Type" = "application/json"
}

try {
    $response = Invoke-RestMethod -Uri $listUrl -Method Get -Headers $headers

    if ($response.success) {
        $existingGateway = $response.result | Where-Object { $_.id -eq $GatewayName }

        if ($existingGateway) {
            Write-Success "✓ Gateway '$GatewayName' already exists!"
            Write-Info "Gateway ID: $($existingGateway.id)"
            Write-Info "Created: $($existingGateway.created_at)"
            Write-Host ""
        } else {
            Write-Warning "Gateway does not exist. Creating it now..."

            # Step 3: Create gateway
            $createUrl = "https://api.cloudflare.com/client/v4/accounts/$AccountId/ai-gateway/gateways"
            $body = @{
                id = $GatewayName
                cache_invalidate_on_update = $true
                cache_ttl = 3600
                collect_logs = $true
                rate_limiting_interval = 60
                rate_limiting_limit = 1000
                rate_limiting_technique = "sliding"
            } | ConvertTo-Json

            $createResponse = Invoke-RestMethod -Uri $createUrl -Method Post -Headers $headers -Body $body

            if ($createResponse.success) {
                Write-Success "✓ Gateway created successfully!"
                Write-Info "Gateway ID: $($createResponse.result.id)"
                Write-Host ""
            } else {
                Write-Error "✗ Failed to create gateway:"
                Write-Error ($createResponse.errors | ConvertTo-Json)
                exit 1
            }
        }
    } else {
        Write-Error "✗ Failed to list gateways:"
        Write-Error ($response.errors | ConvertTo-Json)
        exit 1
    }
} catch {
    Write-Error "✗ API request failed: $_"
    Write-Error $_.Exception.Message
    exit 1
}

# Step 4: Test gateway endpoint
Write-Info "Step 2: Testing gateway endpoint..."
$gatewayEndpoint = "https://gateway.ai.cloudflare.com/v1/$AccountId/$GatewayName/openai/v1/chat/completions"
Write-Info "Endpoint: $gatewayEndpoint"

$testHeaders = @{
    "Authorization" = "Bearer sk-e11b74a937d642e4a91d1a254b673433"
    "Content-Type" = "application/json"
}

$testBody = @{
    model = "deepseek-chat"
    messages = @(
        @{
            role = "user"
            content = "Say hello"
        }
    )
} | ConvertTo-Json

try {
    Write-Info "Sending test request to DeepSeek via gateway..."
    $testResponse = Invoke-RestMethod -Uri $gatewayEndpoint -Method Post -Headers $testHeaders -Body $testBody

    if ($testResponse.choices) {
        Write-Success "✓ Gateway is working!"
        Write-Success "Response: $($testResponse.choices[0].message.content)"
        Write-Host ""
    } else {
        Write-Warning "Gateway responded but format unexpected:"
        Write-Warning ($testResponse | ConvertTo-Json)
    }
} catch {
    Write-Error "✗ Gateway test failed: $_"
    Write-Warning "This might be a configuration issue. Check the dashboard:"
    Write-Warning "https://dash.cloudflare.com/$AccountId/ai/ai-gateway/$GatewayName"
    Write-Host ""
}

# Step 5: Display configuration summary
Write-Info "=================================="
Write-Info "Configuration Summary"
Write-Info "=================================="
Write-Host ""
Write-Info "Gateway Endpoint:"
Write-Host "  $gatewayEndpoint"
Write-Host ""
Write-Info "Environment Variables for athena-llm:"
Write-Host "  AI_GATEWAY_ACCOUNT_ID = `"$AccountId`""
Write-Host "  AI_GATEWAY_NAME = `"$GatewayName`""
Write-Host ""
Write-Info "Dashboard URL:"
Write-Host "  https://dash.cloudflare.com/$AccountId/ai/ai-gateway/$GatewayName"
Write-Host ""
Write-Success "✓ AI Gateway configuration complete!"
Write-Host ""
Write-Info "Next steps:"
Write-Info "1. Update athena-llm/src/index.ts to use the gateway endpoint"
Write-Info "2. Deploy athena-llm: cd athena-llm && npx wrangler deploy"
Write-Info "3. Test with a real request through athena-core"
Write-Host ""
