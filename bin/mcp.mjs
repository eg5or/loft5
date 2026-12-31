import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { inspect } from './project.mjs'

export async function serve(project) {
  project.read()
  const server = new McpServer({ name: 'loft5', version: '0.4.0' })
  const id = z.string().min(1)
  function register(name, description, inputSchema, handle) {
    server.registerTool(
      name,
      {
        description,
        inputSchema: z.strictObject(inputSchema),
        annotations: { readOnlyHint: name !== 'edit_item' },
      },
      async (args) => {
        try {
          const value = await handle(args)
          if (Buffer.isBuffer(value))
            return { content: [{ type: 'image', data: value.toString('base64'), mimeType: 'image/png' }] }
          return { content: [{ type: 'text', text: JSON.stringify(value) }] }
        } catch (error) {
          // Browser traces, absolute paths and raw input stay out of MCP responses.
          const message = error.issues
            ? { issues: error.issues }
            : {
                error:
                  name === 'snapshot'
                    ? 'Cannot render this view. Check the room ID and local Chromium.'
                    : error.code || error instanceof SyntaxError
                      ? 'Cannot read or write this project.'
                      : error.message,
              }
          return { isError: true, content: [{ type: 'text', text: JSON.stringify(message) }] }
        }
      },
    )
  }
  register('scene_info', 'List room ids, counts and current revision in the bound scene.', {}, () => {
    const { plan, revision } = project.read()
    return { ...inspect(plan), revision }
  })
  register('inspect_item', 'Get one item, or one room with the ids inside it.', { id }, ({ id }) => {
    const { plan, revision } = project.read()
    return { item: inspect(plan, id), revision }
  })
  register(
    'edit_item',
    'Patch existing fields of one item. The id cannot change. Requires a current revision.',
    {
      id,
      revision: z.string().length(64),
      patch: z.record(
        z.string(),
        z.union([
          z.string(),
          z.number(),
          z.boolean(),
          z.array(z.number()).max(3),
          z.array(z.string()).length(2),
        ]),
      ),
    },
    ({ id, patch, revision }) => project.edit(id, patch, revision),
  )
  register(
    'snapshot',
    'Render a local PNG from spawn or a reachable room. No file is written.',
    {
      room: id.optional(),
    },
    async ({ room }) => {
      const { plan } = project.read()
      const { snapshot } = await import('./browser.mjs')
      return snapshot(plan, room)
    },
  )
  await server.connect(new StdioServerTransport())
}
