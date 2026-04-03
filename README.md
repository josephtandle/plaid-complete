# Plaid Complete MCP

Stop manually pulling bank data for every fintech workflow.

`plaid-complete` gives your AI assistant full access to the Plaid API: link accounts, fetch transactions, verify identity, pull investment holdings, check balances, and retrieve liabilities — all through a single MCP server.

## Tools

| Tool | Description |
|------|-------------|
| `create_link_token` | Generate a Plaid Link token to start the account connection flow |
| `exchange_public_token` | Exchange a public token for a permanent access token |
| `get_item` | Get metadata about a connected Plaid Item |
| `get_accounts` | List all accounts with type, subtype, and name |
| `get_account_balance` | Get real-time balances (current, available, credit limit) |
| `get_transactions` | Fetch transactions for a date range (up to 500 per call) |
| `get_transactions_sync` | Incrementally sync transactions using a cursor |
| `categorize_transactions` | Group transactions by personal finance category |
| `get_identity` | Retrieve account holder name, email, phone, address |
| `get_auth` | Get ACH routing and account numbers |
| `create_asset_report` | Create an Asset Report for mortgage underwriting |
| `get_asset_report` | Retrieve a completed Asset Report |
| `filter_asset_report` | Create a filtered copy of an Asset Report |
| `get_income_verification` | Retrieve payroll and pay stub data |
| `get_income_summary` | Get projected annual income and pay frequency |
| `get_investment_holdings` | Get portfolio holdings with cost basis and market value |
| `get_investment_transactions` | Retrieve investment transaction history |
| `get_liabilities` | Get credit card, mortgage, and student loan details |
| `search_institutions` | Search for banks and financial institutions by name |
| `get_institution` | Get detailed info about a specific institution |

## Setup

1. Get your Plaid credentials from [dashboard.plaid.com](https://dashboard.plaid.com)
2. Set `PLAID_CLIENT_ID`, `PLAID_SECRET`, and `PLAID_ENV` (sandbox/development/production)
3. Connect through your MCP client

## Quick Start

```
# Link a bank account
create_link_token(user_id="user-123")
# -> use link_token in Plaid Link UI -> get public_token

exchange_public_token(public_token="public-sandbox-...")
# -> save access_token

# Fetch data
get_account_balance(access_token="access-sandbox-...")
get_transactions(access_token="...", start_date="2026-01-01", end_date="2026-03-31")
get_investment_holdings(access_token="...")
get_liabilities(access_token="...")
```

## Health Check

`GET /health` returns `{"status":"ok","server":"plaid-complete","version":"1.0.0"}`

---

Built by [Masterminds](https://mastermindshq.business) — where AI agents get to work.
