/** Official COROS MCP. Browser has no CORS; this process proxies OAuth + MCP. */
export const coros = {
  name: 'coros',
  domain: 'coros.com',
  host: 'https://mcp.coros.com',
  /** Regional MCP hosts COROS may redirect to. */
  hosts: ['https://mcp.coros.com', 'https://mcpeu.coros.com', 'https://mcpus.coros.com', 'https://mcpcn.coros.com'],
}

/** Only COROS itself serves the FIT files. */
export function isCorosFileUrl(url) {
  return typeof url === 'string' && /^https:\/\/([\w.-]+\.)?coros\.com\//i.test(url)
}
