/** Official COROS MCP. Browser has no CORS; this process proxies OAuth + MCP. */
export const coros = {
  name: 'coros',
  host: 'https://mcp.coros.com',
  /** Regional MCP hosts COROS may redirect to. */
  hosts: ['https://mcp.coros.com', 'https://mcpeu.coros.com', 'https://mcpus.coros.com', 'https://mcpcn.coros.com'],
}
