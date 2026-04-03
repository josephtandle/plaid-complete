// @ts-nocheck
/**
 * Plaid Complete MCP Server
 * Full-surface Plaid integration: link, accounts, transactions, identity,
 * assets, income, investments, liabilities, and institutions.
 */

const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const express = require('express');
const fetch = require('node-fetch');
const { z } = require('zod');

const PORT = parseInt(process.env.PORT || '8080', 10);

const PLAID_CLIENT_ID = process.env.PLAID_CLIENT_ID;
const PLAID_SECRET    = process.env.PLAID_SECRET;
const PLAID_ENV       = (process.env.PLAID_ENV || 'sandbox').toLowerCase();

const PLAID_BASE = `https://${PLAID_ENV}.plaid.com`;

// ---------- Core HTTP helper ----------

async function plaidPost(endpoint, body) {
  const url = `${PLAID_BASE}${endpoint}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Plaid-Version': '2020-09-14',
    },
    body: JSON.stringify({
      client_id: PLAID_CLIENT_ID,
      secret: PLAID_SECRET,
      ...body,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    const msg = data.error_message || data.display_message || JSON.stringify(data);
    throw new Error(`Plaid ${res.status} (${data.error_code || 'ERROR'}): ${msg}`);
  }
  return data;
}

// ---------- MCP Server ----------

const server = new McpServer({
  name: 'plaid-complete',
  version: '1.0.0',
});

// ---- 1. Link ----

server.tool(
  'create_link_token',
  'Generate a Plaid Link token to start the account connection flow for a user. The link token is used to initialize Plaid Link in a web or mobile app. Example: create_link_token for user ID "user-123".',
  {
    user_id: z.string().describe('Unique client-side user identifier, e.g. "user-123"'),
    products: z.array(z.string()).optional().describe('Plaid products to initialize, e.g. ["transactions","identity"]. Defaults to transactions, liabilities, investments.'),
    country_codes: z.array(z.string()).optional().describe('ISO 3166-1 alpha-2 country codes, e.g. ["US","CA"]. Defaults to ["US"].'),
    language: z.string().optional().describe('Language for Link UI, e.g. "en". Defaults to "en".'),
    client_name: z.string().optional().describe('App name shown in Plaid Link UI. Defaults to "Plaid Complete".'),
  },
  async ({ user_id, products, country_codes, language, client_name }) => {
    try {
      const data = await plaidPost('/link/token/create', {
        user: { client_user_id: String(user_id) },
        client_name: client_name || 'Plaid Complete',
        products: products || ['transactions', 'liabilities', 'investments'],
        country_codes: country_codes || ['US'],
        language: language || 'en',
      });
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            link_token: data.link_token,
            expiration: data.expiration,
            request_id: data.request_id,
          }, null, 2),
        }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.tool(
  'exchange_public_token',
  'Exchange the temporary public token returned by Plaid Link for a permanent access token. Run this once after a user connects their bank. Example: exchange the public_token from the Link onSuccess callback.',
  {
    public_token: z.string().describe('Temporary public token from Plaid Link onSuccess callback'),
  },
  async ({ public_token }) => {
    try {
      const data = await plaidPost('/item/public_token/exchange', { public_token });
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            access_token: data.access_token,
            item_id: data.item_id,
            request_id: data.request_id,
          }, null, 2),
        }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.tool(
  'get_item',
  'Get metadata about a connected Plaid Item (institution, consent expiry, available products, webhook). Example: get_item for access_token "access-sandbox-abc123".',
  {
    access_token: z.string().describe('Plaid access token for the connected item'),
  },
  async ({ access_token }) => {
    try {
      const data = await plaidPost('/item/get', { access_token });
      return {
        content: [{ type: 'text', text: JSON.stringify(data.item, null, 2) }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ---- 2. Accounts ----

server.tool(
  'get_accounts',
  'List all accounts connected to a Plaid Item including account type, subtype, mask, and official name. Example: get_accounts to see checking, savings, and credit accounts.',
  {
    access_token: z.string().describe('Plaid access token'),
  },
  async ({ access_token }) => {
    try {
      const data = await plaidPost('/accounts/get', { access_token });
      return {
        content: [{ type: 'text', text: JSON.stringify(data.accounts, null, 2) }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.tool(
  'get_account_balance',
  'Get real-time balances for all accounts on a Plaid Item. Returns current balance, available balance, and credit limit. Example: get_account_balance to check how much is in checking today.',
  {
    access_token: z.string().describe('Plaid access token'),
    account_ids: z.array(z.string()).optional().describe('Optional list of specific account IDs to fetch balances for'),
  },
  async ({ access_token, account_ids }) => {
    try {
      const body = { access_token };
      if (account_ids && account_ids.length > 0) body.options = { account_ids };
      const data = await plaidPost('/accounts/balance/get', body);
      return {
        content: [{ type: 'text', text: JSON.stringify(data.accounts, null, 2) }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ---- 3. Transactions ----

server.tool(
  'get_transactions',
  'Fetch paginated bank transactions for a date range. Returns up to 500 per call with merchant name, amount, category, and location. Example: get_transactions from 2026-01-01 to 2026-03-31.',
  {
    access_token: z.string().describe('Plaid access token'),
    start_date: z.string().describe('Start date in YYYY-MM-DD format, e.g. "2026-01-01"'),
    end_date: z.string().describe('End date in YYYY-MM-DD format, e.g. "2026-03-31"'),
    count: z.number().optional().describe('Number of transactions to return (max 500, default 100)'),
    offset: z.number().optional().describe('Offset for pagination, default 0'),
    account_ids: z.array(z.string()).optional().describe('Filter to specific account IDs'),
  },
  async ({ access_token, start_date, end_date, count, offset, account_ids }) => {
    try {
      const options = {
        count: count || 100,
        offset: offset || 0,
      };
      if (account_ids && account_ids.length > 0) options.account_ids = account_ids;
      const data = await plaidPost('/transactions/get', {
        access_token,
        start_date,
        end_date,
        options,
      });
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            transactions: data.transactions,
            total_transactions: data.total_transactions,
            accounts: data.accounts,
          }, null, 2),
        }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.tool(
  'get_transactions_sync',
  'Incrementally sync transactions using a cursor. More efficient than get_transactions for ongoing syncs — only returns added, modified, and removed transactions since last sync. Example: pass cursor="" for first sync, then use returned next_cursor for subsequent calls.',
  {
    access_token: z.string().describe('Plaid access token'),
    cursor: z.string().optional().describe('Cursor from previous sync response. Leave empty for initial sync.'),
    count: z.number().optional().describe('Number of transaction updates to return per page, default 100'),
  },
  async ({ access_token, cursor, count }) => {
    try {
      const body = { access_token, options: { count: count || 100 } };
      if (cursor) body.cursor = cursor;
      const data = await plaidPost('/transactions/sync', body);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            added: data.added,
            modified: data.modified,
            removed: data.removed,
            next_cursor: data.next_cursor,
            has_more: data.has_more,
          }, null, 2),
        }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.tool(
  'categorize_transactions',
  'Enhance transactions with Plaid-enriched personal finance categories using the transactions/enrich endpoint. Returns detailed category hierarchy, merchant info, and payment channel. Example: pass a list of transaction objects to get enriched categorization.',
  {
    access_token: z.string().describe('Plaid access token'),
    start_date: z.string().describe('Start date YYYY-MM-DD'),
    end_date: z.string().describe('End date YYYY-MM-DD'),
  },
  async ({ access_token, start_date, end_date }) => {
    try {
      const data = await plaidPost('/transactions/get', {
        access_token,
        start_date,
        end_date,
        options: { count: 250, offset: 0 },
      });
      // Group by personal_finance_category
      const byCat = {};
      for (const tx of (data.transactions || [])) {
        const cat = tx.personal_finance_category?.primary || tx.category?.[0] || 'Uncategorized';
        if (!byCat[cat]) byCat[cat] = [];
        byCat[cat].push({
          name: tx.name,
          amount: tx.amount,
          date: tx.date,
          merchant_name: tx.merchant_name,
          subcategory: tx.personal_finance_category?.detailed || tx.category?.[1],
        });
      }
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            total: data.total_transactions,
            by_category: byCat,
          }, null, 2),
        }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ---- 4. Identity ----

server.tool(
  'get_identity',
  'Retrieve identity information (name, email, phone, address) for all account holders on a Plaid Item. Example: get_identity to verify who owns the bank account.',
  {
    access_token: z.string().describe('Plaid access token'),
  },
  async ({ access_token }) => {
    try {
      const data = await plaidPost('/identity/get', { access_token });
      return {
        content: [{ type: 'text', text: JSON.stringify(data.accounts, null, 2) }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.tool(
  'get_auth',
  'Get ACH account numbers and routing numbers for bank accounts. Required for initiating ACH transfers. Example: get_auth to retrieve routing/account numbers for a checking account.',
  {
    access_token: z.string().describe('Plaid access token'),
    account_ids: z.array(z.string()).optional().describe('Filter to specific account IDs'),
  },
  async ({ access_token, account_ids }) => {
    try {
      const body = { access_token };
      if (account_ids && account_ids.length > 0) body.options = { account_ids };
      const data = await plaidPost('/auth/get', body);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            accounts: data.accounts,
            numbers: data.numbers,
          }, null, 2),
        }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ---- 5. Assets ----

server.tool(
  'create_asset_report',
  'Create a Plaid Asset Report for mortgage and lending underwriting. Generates a snapshot of bank account history over a specified number of days. Example: create_asset_report for 90 days of history.',
  {
    access_tokens: z.array(z.string()).describe('List of Plaid access tokens to include in the report'),
    days_requested: z.number().describe('Number of days of history to include (1-730)'),
    user_name: z.string().optional().describe('Full name of the user for the report, e.g. "Jane Doe"'),
    user_email: z.string().optional().describe('Email of the user for the report'),
    client_report_id: z.string().optional().describe('Your internal ID to tag this report'),
  },
  async ({ access_tokens, days_requested, user_name, user_email, client_report_id }) => {
    try {
      const body = {
        access_tokens,
        days_requested,
        options: {},
      };
      if (user_name || user_email || client_report_id) {
        body.options.user = {};
        if (user_name) body.options.user.name = user_name;
        if (user_email) body.options.user.email = user_email;
        if (client_report_id) body.options.client_report_id = client_report_id;
      }
      const data = await plaidPost('/asset_report/create', body);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            asset_report_id: data.asset_report_id,
            asset_report_token: data.asset_report_token,
            request_id: data.request_id,
          }, null, 2),
        }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.tool(
  'get_asset_report',
  'Retrieve a completed Plaid Asset Report. Reports are generated asynchronously — poll until available. Returns account balances, transaction history, and days of negative balance. Example: get_asset_report with asset_report_token from create_asset_report.',
  {
    asset_report_token: z.string().describe('Token returned by create_asset_report'),
    include_insights: z.boolean().optional().describe('Include transaction insights like "days_available" (requires Assets Plus). Default false.'),
  },
  async ({ asset_report_token, include_insights }) => {
    try {
      const data = await plaidPost('/asset_report/get', {
        asset_report_token,
        include_insights: include_insights || false,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(data.report, null, 2) }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.tool(
  'filter_asset_report',
  'Create a filtered copy of an Asset Report with specific accounts removed. Useful when a borrower has accounts they want excluded from the report. Example: filter_asset_report to remove a savings account before sharing with lender.',
  {
    asset_report_token: z.string().describe('Original asset report token'),
    account_ids_to_exclude: z.array(z.string()).describe('List of account IDs to exclude from the filtered report'),
  },
  async ({ asset_report_token, account_ids_to_exclude }) => {
    try {
      const data = await plaidPost('/asset_report/filter', {
        asset_report_token,
        account_ids_to_exclude,
      });
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            asset_report_token: data.asset_report_token,
            asset_report_id: data.asset_report_id,
            request_id: data.request_id,
          }, null, 2),
        }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ---- 6. Income ----

server.tool(
  'get_income_verification',
  'Retrieve income verification data (payroll records, pay stubs) from a Plaid Item that has completed income verification. Example: get_income_verification to confirm employment and salary for a loan application.',
  {
    access_token: z.string().describe('Plaid access token'),
  },
  async ({ access_token }) => {
    try {
      const data = await plaidPost('/income/verification/payrolldata/get', { access_token });
      return {
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.tool(
  'get_income_summary',
  'Get a summary of verified income including projected annual income, pay frequency, and employer information. Example: get_income_summary for a quick snapshot of borrower income.',
  {
    access_token: z.string().describe('Plaid access token'),
  },
  async ({ access_token }) => {
    try {
      const data = await plaidPost('/income/verification/summary/get', { access_token });
      return {
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ---- 7. Investments ----

server.tool(
  'get_investment_holdings',
  'Get current investment holdings including securities, quantities, cost basis, and market value. Supports stocks, ETFs, mutual funds, options, and crypto. Example: get_investment_holdings to see a portfolio snapshot.',
  {
    access_token: z.string().describe('Plaid access token'),
    account_ids: z.array(z.string()).optional().describe('Filter to specific investment account IDs'),
  },
  async ({ access_token, account_ids }) => {
    try {
      const body = { access_token };
      if (account_ids && account_ids.length > 0) body.options = { account_ids };
      const data = await plaidPost('/investments/holdings/get', body);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            holdings: data.holdings,
            securities: data.securities,
            accounts: data.accounts,
          }, null, 2),
        }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.tool(
  'get_investment_transactions',
  'Retrieve investment transaction history (buys, sells, dividends, interest). Example: get_investment_transactions from 2026-01-01 to 2026-03-31 to see all trades.',
  {
    access_token: z.string().describe('Plaid access token'),
    start_date: z.string().describe('Start date in YYYY-MM-DD format'),
    end_date: z.string().describe('End date in YYYY-MM-DD format'),
    count: z.number().optional().describe('Number of transactions to return (default 100)'),
    offset: z.number().optional().describe('Pagination offset, default 0'),
    account_ids: z.array(z.string()).optional().describe('Filter to specific account IDs'),
  },
  async ({ access_token, start_date, end_date, count, offset, account_ids }) => {
    try {
      const body = {
        access_token,
        start_date,
        end_date,
        options: {
          count: count || 100,
          offset: offset || 0,
        },
      };
      if (account_ids && account_ids.length > 0) body.options.account_ids = account_ids;
      const data = await plaidPost('/investments/transactions/get', body);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            investment_transactions: data.investment_transactions,
            securities: data.securities,
            accounts: data.accounts,
            total_investment_transactions: data.total_investment_transactions,
          }, null, 2),
        }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ---- 8. Liabilities ----

server.tool(
  'get_liabilities',
  'Retrieve detailed liability data including credit cards (minimum payment, last payment), mortgages (interest rate, escrow balance), and student loans (outstanding principal, payment plan). Example: get_liabilities to see all debts and payoff info.',
  {
    access_token: z.string().describe('Plaid access token'),
    account_ids: z.array(z.string()).optional().describe('Filter to specific account IDs'),
  },
  async ({ access_token, account_ids }) => {
    try {
      const body = { access_token };
      if (account_ids && account_ids.length > 0) body.options = { account_ids };
      const data = await plaidPost('/liabilities/get', body);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            liabilities: data.liabilities,
            accounts: data.accounts,
          }, null, 2),
        }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ---- 9. Institutions ----

server.tool(
  'search_institutions',
  'Search for financial institutions by name or keyword. Returns institution ID, name, and supported Plaid products. Example: search_institutions for "Chase" to find its institution_id.',
  {
    query: z.string().describe('Search query, e.g. "Chase" or "Bank of America"'),
    products: z.array(z.string()).optional().describe('Filter by supported products, e.g. ["transactions","auth"]'),
    country_codes: z.array(z.string()).optional().describe('ISO country codes to filter results, e.g. ["US"]. Defaults to ["US"].'),
    count: z.number().optional().describe('Number of results to return (max 500, default 10)'),
    offset: z.number().optional().describe('Pagination offset, default 0'),
  },
  async ({ query, products, country_codes, count, offset }) => {
    try {
      const data = await plaidPost('/institutions/search', {
        query,
        products: products || [],
        country_codes: country_codes || ['US'],
        options: {
          count: count || 10,
          offset: offset || 0,
        },
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(data.institutions, null, 2) }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.tool(
  'get_institution',
  'Get detailed information about a specific institution by its Plaid institution ID, including OAuth support, products, logo URL, and primary color. Example: get_institution for institution_id "ins_3" (Chase).',
  {
    institution_id: z.string().describe('Plaid institution ID, e.g. "ins_3" for Chase'),
    country_codes: z.array(z.string()).optional().describe('ISO country codes, e.g. ["US"]. Defaults to ["US"].'),
    include_optional_metadata: z.boolean().optional().describe('Include logo and primary color URL. Default true.'),
  },
  async ({ institution_id, country_codes, include_optional_metadata }) => {
    try {
      const data = await plaidPost('/institutions/get_by_id', {
        institution_id,
        country_codes: country_codes || ['US'],
        options: {
          include_optional_metadata: include_optional_metadata !== false,
        },
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(data.institution, null, 2) }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ---------- Express app + health ----------

const app = express();
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', server: 'plaid-complete', version: '1.0.0' });
});

app.post('/mcp', async (req, res) => {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => transport.close());
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

app.get('/mcp', async (req, res) => {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => transport.close());
  await server.connect(transport);
  await transport.handleRequest(req, res);
});

app.delete('/mcp', async (req, res) => {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => transport.close());
  await server.connect(transport);
  await transport.handleRequest(req, res);
});

app.listen(PORT, () => {
  console.log(`plaid-complete MCP server listening on port ${PORT}`);
});
