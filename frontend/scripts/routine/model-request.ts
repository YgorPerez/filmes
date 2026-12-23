// What the agent may ask of the model with the owner's login (#2933): a conversation and tools that run in the
// sandbox. The API can also run tools of its own, call MCP servers and fetch addresses, all from outside the sandbox;
// none of that is in this list. What is not here is refused, so a feature the API gains is refused too.

type Holds = (value: unknown) => boolean

const any: Holds = () => true
const isText: Holds = (value) => typeof value === 'string'
const is =
  (word: string): Holds =>
  (value) =>
    value === word
const list =
  (each: Holds): Holds =>
  (value) =>
    Array.isArray(value) && value.every(each)

/** An object with these fields at most, each as it says. */
const only =
  (fields: Readonly<Record<string, Holds>>): Holds =>
  (value) =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([name, field]) => Object.hasOwn(fields, name) && fields[name]!(field),
    )

const oneOf =
  (...forms: Holds[]): Holds =>
  (value) =>
    forms.some((form) => form(value))

/** A block, whose `type` says what else it has. */
const block = (
  type: string,
  fields: Readonly<Record<string, Holds>>,
): Holds => {
  const form = only({ type: any, cache_control: any, ...fields })
  return (value) => form(value) && (value as { type?: unknown }).type === type
}

const textBlock = block('text', { text: isText, citations: any })
/** The bytes come in the request: never an address or a file to fetch. */
const inline = only({
  type: oneOf(is('base64'), is('text')),
  media_type: isText,
  data: isText,
})
const image = block('image', { source: inline })
const document = block('document', {
  source: inline,
  title: any,
  context: any,
  citations: any,
})
const said = (...blocks: Holds[]) => oneOf(isText, list(oneOf(...blocks)))

const message = only({
  role: isText,
  content: said(
    textBlock,
    image,
    document,
    block('thinking', { thinking: isText, signature: isText }),
    block('redacted_thinking', { data: isText }),
    // Its `input` is what the sandbox's own tool was asked.
    block('tool_use', { id: isText, name: isText, input: any, caller: any }),
    block('tool_result', {
      tool_use_id: isText,
      is_error: any,
      content: said(textBlock, image, document),
    }),
  ),
  output_config: any,
})

/** A tool with another `type` is the provider's, and runs there. */
const tool = only({
  type: is('custom'),
  name: isText,
  description: isText,
  input_schema: any,
  cache_control: any,
  defer_loading: any,
  eager_input_streaming: any,
  strict: any,
})

const request = only({
  model: isText,
  messages: list(message),
  system: said(textBlock),
  tools: list(tool),
  tool_choice: any,
  metadata: any,
  max_tokens: any,
  thinking: any,
  temperature: any,
  stop_sequences: any,
  context_management: any,
  output_config: any,
  stream: any,
})

/** The request to pass on, written again from what was read, so that nobody
 * else reads it another way. Null when it asks for anything else. */
export function modelRequest(body: string): string | null {
  try {
    const asked: unknown = JSON.parse(body)
    return request(asked) ? JSON.stringify(asked) : null
  } catch {
    return null
  }
}
