import assert from 'node:assert/strict'
import { KIND_IN_BODY, STRENGTH_IN_BODY } from '@filmes/engine'
import { describe, test } from 'vite-plus/test'
import { INSTRUCTIONS, SERVER_INFO, TOOLS } from '../src/index.ts'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

describe('the server', () => {
  test('lists the tools, English names and PT-BR descriptions', async () => {
    const { client } = await connect(useFixture())

    const { tools } = await client.listTools()

    assert.deepEqual(
      tools.map((t) => t.name),
      [
        'open_sessions',
        'recommend',
        'billboard',
        'answer_billboard',
        'verify_answer',
        'confirm_tonight',
        'surprise',
        'record_feedback',
        'edit_attendees',
        'edit_session_request',
        'delete_session',
        'search_catalog',
        'content_notes',
        'releases',
        'shelves',
        'tip',
        'film_details',
        'browse_catalog',
        'search_tags',
        'person',
        'stats',
        'household',
        'diary_add',
        'diary_list',
        'list_create',
        'list_add_film',
        'lists',
        'search_sagas',
        'saga_films',
        'record_seen',
        'import',
        'import_queue',
        'export',
        'consult',
        'evaluate',
      ],
    )
    for (const tool of tools)
      assert.match(tool.description ?? '', /Sessão|Pessoa|Recomendação|banco/)
    assert.deepEqual(
      TOOLS.map((t) => t.name),
      tools.map((t) => t.name),
    )
  })

  test('describes the effects of the Session tools', async () => {
    const { client } = await connect(useFixture())
    const { tools } = await client.listTools()
    const annotations = Object.fromEntries(
      tools.map((tool) => [tool.name, tool.annotations]),
    )
    assert.deepEqual(annotations.open_sessions, {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    })
    assert.deepEqual(annotations.recommend, {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: true,
    })
    assert.deepEqual(annotations.billboard, {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    })
    assert.deepEqual(annotations.answer_billboard, {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    })
    // It posts to the Trakt of a Presente who connected.
    assert.deepEqual(annotations.record_feedback, {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: true,
    })
    // No undo: the Dono confirms first.
    assert.deepEqual(annotations.delete_session, {
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    })
  })

  test('sends the instructions, with the PT words for the output values', async () => {
    const { client } = await connect(useFixture())

    assert.deepEqual(client.getServerVersion(), SERVER_INFO)
    const instructions = client.getInstructions()
    assert.equal(instructions, INSTRUCTIONS)
    for (const [value, word] of Object.entries({
      ...STRENGTH_IN_BODY,
      ...KIND_IN_BODY,
    }))
      assert.ok(instructions?.includes(`\`${value}\` é ${word}`), value)
    // Every tool is in the instructions, and none is said to be missing.
    assert.doesNotMatch(instructions ?? '', /ainda não dá para fazer/)
    const named = new Set(
      [...(instructions ?? '').matchAll(/`([a-z]+(?:_[a-z]+)*)`/g)].map(
        (m) => m[1],
      ),
    )
    for (const tool of TOOLS) assert.ok(named.has(tool.name), tool.name)
  })

  test('explains that a comment about the film leaves it on screen', async () => {
    const { client } = await connect(useFixture())
    assert.match(client.getInstructions() ?? '', /Só sobre o filme/)
    assert.match(
      client.getInstructions() ?? '',
      /Um comentário, mesmo negativo, deixa o filme na tela/,
    )
  })

  test("continues today's open Session instead of opening another (#548)", async () => {
    const { client } = await connect(useFixture())

    const instructions = client.getInstructions() ?? ''

    assert.match(
      instructions,
      /Sessão aberta de hoje[^\n]*`edit_attendees`[^\n]*não um `recommend` novo/,
    )
    // Only when the groups overlap; another group is a new Session (#1117).
    assert.match(
      instructions,
      /alguém do pedido além dele[^\n]*ninguém do pedido além do Dono está nela, é outro grupo: um `recommend` novo/,
    )
  })

  test("asks for each Presente's Nota prevista on the film's line", async () => {
    const { client } = await connect(useFixture())

    const instructions = client.getInstructions() ?? ''

    assert.ok(
      instructions.includes('Fronteira (2008) — previsto: Ana 8,3, Bruno 7,1'),
    )
    assert.match(instructions, /Presente sem Nota prevista fica fora da lista/)
    assert.match(instructions, /filme sem nenhuma não tem "previsto"/)
    assert.match(instructions, /`predictedRatings`/)
    // The rule is in the tool too, in case the instructions never reach the model (#75).
    const { tools } = await client.listTools()
    const billboard = tools.find((t) => t.name === 'billboard')
    assert.match(
      billboard?.description ?? '',
      /Fronteira \(2008\) — previsto: Ana 8,3, Bruno 7,1/,
    )
  })

  test('runs every call as the logged-in Pessoa', async () => {
    const { ok } = await connect(useFixture(), 'iara')

    const recommendation = await ok('recommend', { attendees: ['dono'] })
    const billboard = await ok('billboard', {
      session: recommendation.session.id,
    })

    assert.deepEqual(recommendation.attendees, ['iara'])
    assert.deepEqual(
      billboard.billboard.attendees.map(
        (p: { slug: string; label: string }) => [p.slug, p.label],
      ),
      [['iara', 'Você']],
    )
  })
})
