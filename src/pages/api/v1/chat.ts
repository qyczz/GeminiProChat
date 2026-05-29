import { startChatAndSendMessageStream } from '@/utils/openAI'
import type { ChatMessage } from '@/types'
import type { APIRoute } from 'astro'

const accessKey = import.meta.env.API_ACCESS_KEY || ''

const jsonError = (message: string, status: number) =>
  new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const normalizeMessages = (rawMessages: any[]): ChatMessage[] => {
  return rawMessages.map((msg) => {
    const role = msg.role === 'assistant' || msg.role === 'model' ? 'model' : 'user'
    const parts = Array.isArray(msg.parts)
      ? msg.parts.map((part: any) => ({ text: typeof part === 'string' ? part : part?.text ?? '' }))
      : [{ text: typeof msg.content === 'string' ? msg.content : '' }]
    return { role, parts }
  })
}

export const post: APIRoute = async(context) => {
  if (!accessKey)
    return jsonError('API access is disabled. Set the API_ACCESS_KEY environment variable to enable it.', 503)

  const authHeader = context.request.headers.get('authorization') || ''
  const token = authHeader.replace(/^Bearer\s+/i, '').trim()
  if (token !== accessKey)
    return jsonError('Invalid or missing API key.', 401)

  let body: any
  try {
    body = await context.request.json()
  } catch {
    return jsonError('Invalid JSON body.', 400)
  }

  let messages: ChatMessage[] = Array.isArray(body.messages) ? normalizeMessages(body.messages) : []
  if (typeof body.prompt === 'string' && body.prompt.length > 0)
    messages = [...messages, { role: 'user', parts: [{ text: body.prompt }] }]

  if (messages.length === 0 || messages[messages.length - 1].role !== 'user')
    return jsonError('Invalid message history: the last message must be from the user role (or provide a "prompt").', 400)

  try {
    const history = messages.slice(0, -1)
    const newMessage = messages[messages.length - 1].parts.map(part => part.text).join('')

    const responseStream = await startChatAndSendMessageStream(history, newMessage)

    return new Response(responseStream, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  } catch (error) {
    console.error(error)
    const errorMessage = error.message || 'Unexpected error.'
    const regex = /https?:\/\/[^\s]+/g
    const filteredMessage = errorMessage.replace(regex, '').trim()
    const messageParts = filteredMessage.split('[400 Bad Request]')
    const cleanMessage = messageParts.length > 1 ? messageParts[1].trim() : filteredMessage

    return jsonError(cleanMessage, 500)
  }
}
