import type { Meta, StoryObj } from '@storybook/react-vite'
import { HouseholdLoginForm } from '../household-login'
export default {
  title: 'Casa/Acesso compartilhado',
  component: HouseholdLoginForm,
} satisfies Meta<typeof HouseholdLoginForm>
type Story = StoryObj<typeof HouseholdLoginForm>
export const SignIn: Story = {}
export const SetLogin: Story = { args: { household: 'casa-do-bruno' } }
