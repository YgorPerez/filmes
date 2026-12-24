import type { PlaybackResume } from '@filmes/finder/handoff'
import { clockText } from '@filmes/finder/live'
import { languageName } from '@filmes/finder/web-player'

export function VlcGuidance({ resume }: { resume?: PlaybackResume }) {
  return (
    <div className="text-caption text-fg-2">
      <p>
        Se o VLC não retomar em {clockText(resume?.position ?? 0)}, ajuste o
        tempo.{' '}
        {resume?.subtitles === null
          ? 'Se aparecer uma legenda, desligue-a no VLC.'
          : resume?.subtitles
            ? 'Em Legendas, selecione ' +
              languageName(resume.subtitles) +
              ' ou adicione o arquivo de legenda se a faixa não aparecer.'
            : 'Confira a legenda no VLC e selecione a faixa desejada.'}
      </p>
      <p>
        O Finder mantém sua posição. O progresso no VLC não volta ao Finder. Se
        o VLC não abrir, confira se está instalado ou tente novamente aqui.
      </p>
    </div>
  )
}
