import { HouseholdSignIn } from '@filmes/finder/screens'
import { Button } from './ds/button'
import { RequiredField } from './household-field'

/** The Casa's Acesso compartilhado: its identifier and a new password. */
export function HouseholdAccessForm({ household }: { household: string }) {
  return (
    <form method="post" action="/api/casa/salvar">
      <input type="hidden" name="casa" value={household} />
      <HouseholdSignIn
        setting
        field={(name, label) => (
          <div className="mb-4">
            <RequiredField
              label={label}
              name={name}
              minLength={4}
              {...(name === 'senha'
                ? {
                    type: 'password',
                    autoComplete: 'new-password',
                    maxLength: 128,
                  }
                : {
                    autoComplete: 'username',
                    maxLength: 48,
                    pattern: '[a-zA-Z0-9\\-]{4,48}',
                  })}
            />
          </div>
        )}
        submit={(label) => (
          <Button type="submit" variant="secondary">
            {label}
          </Button>
        )}
      />
    </form>
  )
}
