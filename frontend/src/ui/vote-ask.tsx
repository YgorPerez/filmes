import { buttonVariants } from './session-actions'
import { FIELD } from './ds/field-class'
import { Option } from './ds/option'
import { VOTE_ASK } from './vote-ask.copy'

// Nada agradou? on the swipe (#1586): her deck and then her batch of 5
// ended with no sim, so the vote asks what she wants tonight instead of a
// third batch, as the Cartaz does after two lists with nothing kept
// (#549): the Clima chips and the request box. It sits in the deck's form,
// above the recap: "Pedir outra lista" sends her answers with what she
// asked for (`pedir-clima`, `pedido`), and the Session is redone with it.

export function VoteAsk({
  moods,
  sending = false,
}: {
  /** The Climas offered (`moodChoices`). */
  moods: readonly string[]
  sending?: boolean
}) {
  return (
    <section
      aria-labelledby="pedir-votos"
      className="flex flex-col gap-md rounded-md border border-line bg-raised p-xl"
    >
      <h2
        id="pedir-votos"
        className="text-title-m font-stretch-condensed text-balance"
      >
        {VOTE_ASK.title}
      </h2>
      <p className="text-caption text-pretty text-fg-2">{VOTE_ASK.lead}</p>
      {moods.length > 0 && (
        <fieldset className="flex flex-col gap-xs">
          <legend className="mb-xs text-control-s">
            {VOTE_ASK.moods}{' '}
            <span className="font-normal text-fg-2">{VOTE_ASK.moodsHint}</span>
          </legend>
          <div className="flex flex-wrap gap-sm">
            {moods.map((mood) => (
              <Option key={mood} name="pedir-clima" value={mood}>
                {mood}
              </Option>
            ))}
          </div>
        </fieldset>
      )}
      <label className="flex flex-col gap-xs">
        <span className="text-control-s">
          {VOTE_ASK.request}{' '}
          <span className="font-normal text-fg-2">{VOTE_ASK.requestHint}</span>
        </span>
        <textarea name="pedido" rows={2} className={FIELD} />
      </label>
      <button
        type="submit"
        disabled={sending}
        className={buttonVariants({
          variant: 'option',
          className: 'self-start',
        })}
      >
        {VOTE_ASK.send}
      </button>
    </section>
  )
}
