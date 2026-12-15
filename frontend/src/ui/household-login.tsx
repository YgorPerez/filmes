import { HouseholdSignIn } from '@filmes/finder/screens'
import { FIELD, buttonClass } from './ds/button-class'
export function HouseholdLoginForm({ household }: { household?: string }) {
  return (
    <form
      method="post"
      action={household ? '/api/casa/salvar' : '/api/casa/entrar'}
    >
      {household && <input type="hidden" name="casa" value={household} />}
      <HouseholdSignIn
        setting={!!household}
        field={(name, label) => (
          <label className="mb-4 flex flex-col gap-2 text-body-m">
            {label}
            <input
              required
              name={name}
              className={FIELD}
              type={name === 'senha' ? 'password' : 'text'}
              autoComplete={
                name === 'identificador'
                  ? 'username'
                  : household
                    ? 'new-password'
                    : 'current-password'
              }
              minLength={name === 'senha' ? 12 : 4}
              maxLength={name === 'senha' ? 128 : 48}
              pattern={
                name === 'identificador' ? '[a-zA-Z0-9\\-]{4,48}' : undefined
              }
            />
          </label>
        )}
        submit={(label) => (
          <button
            type="submit"
            className={buttonClass({
              variant: household ? 'secondary' : 'primary',
            })}
          >
            {label}
          </button>
        )}
      />
    </form>
  )
}
