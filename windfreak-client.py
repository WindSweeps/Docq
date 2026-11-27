"""Invoke one local Windfreak MCP tool for the Atom Studio inspector."""
import asyncio
import json
import sys

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def main():
    request = json.load(sys.stdin)
    server = StdioServerParameters(command=sys.executable, args=["-m", "windfreak_mcp"])
    async with stdio_client(server) as (reader, writer), ClientSession(reader, writer) as client:
        await client.initialize()
        result = await client.call_tool(request["name"], request["arguments"])
        print(json.dumps({"error": result.isError, "result": result.content[0].text}))


if __name__ == "__main__":
    asyncio.run(main())
