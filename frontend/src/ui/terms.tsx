import type { ReactNode } from 'react'
import { PRIVACY_EMAIL, PRIVACY_PATH, TERMS } from '#/content/terms'
import { AppLink } from './ds/button'
import { PageHead } from './ds/page-head'
import { longDate } from './dates'

// `/termos` (#2533, map #2531): the Termos de uso, open to anyone, in the
// light `OutsideShell`. The version and the day it took effect come from
// `TERMS`, the one place the acceptance (#2534) reads them from too. No
// clause waives our liability: CDC art. 51 I voids that.

const LINK = 'text-ink underline underline-offset-3 hover:text-ink-2 tap-target'

function Mail() {
  return (
    <a href={`mailto:${PRIVACY_EMAIL}`} className={LINK}>
      {PRIVACY_EMAIL}
    </a>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-md border-t border-rule pt-lg">
      <h2 className="font-display text-row-title text-balance">{title}</h2>
      {children}
    </section>
  )
}

function List({ children }: { children: ReactNode }) {
  return <ul className="flex list-disc flex-col gap-xs pl-xl">{children}</ul>
}

function WhoWeAre() {
  return (
    <Section title="1. Quem somos">
      <p>
        O Finder, em finder.temestudo.cloud, recomenda filmes e séries e ajuda
        um grupo a escolher o que ver junto. Quem o mantém é a Escala as Dores,
        CNPJ 60.431.991/0001-99, microempresa de São Paulo/SP. Aqui, "nós" é
        essa empresa e "você" é quem usa o Finder.
      </p>
      <p>
        O Finder é um projeto pessoal, sem anúncios e sem cobrança. Junto com
        estes termos vale a{' '}
        <AppLink href={PRIVACY_PATH} className={LINK}>
          Política de privacidade
        </AppLink>
        , que diz quais dados guardamos e o que fazemos com eles.
      </p>
    </Section>
  )
}

function AccountAndAge() {
  return (
    <Section title="2. A conta e a idade">
      <p>
        Você entra com a sua conta do Google; não há senha nossa. Para ter conta
        no Finder, você precisa ter 18 anos ou mais e declara isso no cadastro.
        Se não tem 18 anos, não crie conta.
      </p>
      <p>
        A conta é sua: não a empreste. O que for feito por ela conta como feito
        por você, a não ser que alguém tenha entrado por uma falha nossa. Você
        pode excluir a conta quando quiser, em Meu gosto.
      </p>
      <p>
        Quem vota numa Sessão pelo link ou pelo código, sem conta, também segue
        as regras de convivência da seção 4.
      </p>
    </Section>
  )
}

function WhatYouPublish() {
  return (
    <Section title="3. O que você publica e o que você cadastra">
      <p>
        Você responde pelo que escreve e publica no Finder: Resenhas,
        comentários, Listas, o seu Perfil e o nome que aparece nele. O texto
        continua seu. Enquanto ele estiver público, você nos permite mostrá-lo
        no Finder a quem pode vê-lo; ao apagá-lo ou torná-lo privado, ele sai de
        vista.
      </p>
      <p>
        Você escolhe se o seu Perfil e o seu Histórico são públicos ou privados,
        e pode mudar isso quando quiser.
      </p>
      <p>
        No Finder você também cadastra outras pessoas: quem vê filmes com você,
        com nome, notas e, se quiser, o e-mail. Cadastre só quem sabe disso e
        concorda, e só o que for preciso para a recomendação. Você responde por
        esses dados.
      </p>
    </Section>
  )
}

function HouseRules() {
  return (
    <Section title="4. Regras de convivência">
      <p>Ao usar o Finder, você concorda em não:</p>
      <List>
        <li>ofender, ameaçar ou perseguir alguém;</li>
        <li>publicar discurso de ódio ou conteúdo sexual;</li>
        <li>contar o que acontece num filme sem marcar o Spoiler;</li>
        <li>mandar propaganda ou spam;</li>
        <li>
          publicar texto ou imagem de outra pessoa sem ter o direito de fazer
          isso;
        </li>
        <li>expor dados pessoais de alguém sem a permissão dela;</li>
        <li>usar a conta de outra pessoa ou se passar por ela;</li>
        <li>
          tentar entrar onde não tem acesso, derrubar o Finder ou atrapalhar
          quem o usa.
        </li>
      </List>
    </Section>
  )
}

function Moderation() {
  return (
    <Section title="5. Denúncia, Bloqueio e Oculto">
      <p>
        Se uma Resenha, uma Lista, um comentário ou um Perfil fere estas regras,
        denuncie pelo próprio item, com um motivo: spam, assédio, discurso de
        ódio, conteúdo sexual, spoiler sem aviso, direito autoral ou outro. A
        Denúncia vai para os admins do Finder.
      </p>
      <p>
        Um admin lê a Denúncia e decide se mantém o item ou se o oculta. O item
        oculto some para os outros; só você, se for o autor, e os admins
        continuam vendo, com um aviso do motivo. Um admin pode ocultar o Perfil
        inteiro de quem fere as regras de novo e de novo. Se você discorda de
        uma decisão, escreva para <Mail /> e peça que ela seja revista.
      </p>
      <p>
        Você pode bloquear qualquer Perfil. O Bloqueio vale para os dois lados:
        nenhum vê o Perfil, o Histórico, as Listas e os comentários do outro, e
        quem seguia deixa de seguir.
      </p>
      <p>
        Num caso grave ou repetido, podemos fechar o acesso da conta. Antes,
        avisamos pelo e-mail dela e dizemos o motivo, a não ser que o caso peça
        ação imediata.
      </p>
    </Section>
  )
}

function Takedown() {
  return (
    <Section title="6. Direito autoral e pedidos de remoção">
      <p>
        Se algo publicado no Finder usa uma obra sua sem licença, ou fere um
        direito seu, você pode pedir a remoção, com conta ou sem. Com conta,
        denuncie o item com o motivo "Direito autoral". Sem conta, ou se
        preferir, escreva para <Mail /> com:
      </p>
      <List>
        <li>o seu nome e um jeito de falar com você;</li>
        <li>o endereço da página do Finder onde está o conteúdo;</li>
        <li>qual obra ou direito seu ele fere, e por quê.</li>
      </List>
      <p>
        Uma pessoa lê cada pedido e responde em até 5 dias úteis. Se o pedido
        procede, ocultamos o conteúdo, e o autor vê o aviso com o motivo. Se não
        procede, dizemos por quê.
      </p>
    </Section>
  )
}

function AsIs() {
  return (
    <Section title="7. O Finder como ele é">
      <p>
        O Finder é gratuito. Ele pode ficar fora do ar ou lento de vez em
        quando, por manutenção ou por problema nos serviços que usamos, e não
        prometemos que ele nunca vai parar. As recomendações são sugestões. Os
        dados dos filmes vêm de fontes de fora, listadas nos{' '}
        <AppLink href="/creditos" className={LINK}>
          Créditos
        </AppLink>
        , e podem ter erros.
      </p>
      <p>
        Nada disso tira um direito seu. Se o Finder causar um dano por um
        defeito dele, respondemos como manda a lei, em especial o Código de
        Defesa do Consumidor.
      </p>
    </Section>
  )
}

function Changes() {
  return (
    <Section title="8. Mudanças nestes termos">
      <p>
        Cada versão destes termos tem um número e a data em que passa a valer,
        no topo desta página. Quando a mudança alterar o que pedimos de você,
        avisamos no Finder e pedimos o seu aceite de novo.
      </p>
    </Section>
  )
}

function Contact() {
  return (
    <Section title="9. Contato, leis e foro">
      <p>
        Dúvidas sobre estes termos, pedidos sobre os seus dados e pedidos de
        remoção: <Mail />.
      </p>
      <p>
        Estes termos seguem as leis do Brasil. Se houver um processo, ele pode
        correr no foro da cidade onde você mora.
      </p>
    </Section>
  )
}

/** The page: the title, the version and the sections. */
export function Terms() {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-2xl px-2xl py-3xl text-pretty">
      <PageHead
        title="Termos de uso"
        lead="As regras para usar o Finder. Leia com calma: são curtas."
      />
      <p className="text-meta text-ink-2">
        Versão {TERMS.version}, em vigor desde {longDate(TERMS.effective)}.
      </p>

      <WhoWeAre />
      <AccountAndAge />
      <WhatYouPublish />
      <HouseRules />
      <Moderation />
      <Takedown />
      <AsIs />
      <Changes />
      <Contact />
    </main>
  )
}
