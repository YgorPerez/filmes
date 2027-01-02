# Comparação pareada de reprodução (#5708)

Na raiz, rode `pnpm exec vp test run scripts/paired-playback-report.test.ts`.
Os casos usam somente dados inventados em memória. Para gerar o JSON na jornada
do laboratório, importe `pairedPlaybackReport` de `./paired-playback-report.ts`
e serialize o retorno com `JSON.stringify(pairedPlaybackReport(pairs))`.

Cada item de `pairs` contém duas tentativas na ordem em que ocorreram. Alterne
Finder e Stremio nos dois sentidos para cada estado de cache e cliente. Reserve
uma entrada com `start: 'missing'` e medições nulas para uma tentativa ausente.
Use números locais para aparelho, versão de cada cliente e ambiente (servidor,
rede e carga fixados). Mantenha as versões fixas ao repetir a série. Só preencha
`verifiedFile` depois de verificar o arquivo de forma independente. Sem prova,
use `null`. O relatório descarta esse identificador e campos extras. Forneça
apenas dados sintéticos tipados. A função não valida documentos externos.

O relógio monotônico começa na intenção de Play. O início passa até 8.000 ms
inclusive, quando há imagem em movimento com áudio. Cada janela consecutiva de
600.000 ms a partir desse instante passa com menos de 6.000 ms de espera.
Informe a duração observada, o tempo sem cobertura e a espera de cada janela,
inclusive da última fração. Uma lacuna positiva invalida a janela inteira.
Alturas são em pixels, intervenções em contagem, CPU em porcentagem, pico de
memória em MiB e temperatura em °C, medidos no mesmo intervalo e pelo mesmo
método nos dois lados. Use valores nulos para custos desconhecidos.

O campo `reason` mostra a primeira restrição do par. Os dois registros preservam
os resultados individuais. `comparable` indica que o par admite comparação,
mesmo quando excede um limite. Play natural fica separado dos controles e das
escolhas manuais. O relatório não classifica clientes nem certifica equilíbrio
da série, precisão dos sensores ou saída física. Os quatro intervalos sem
cobertura do Desktop do #5567 foram reproduzidos em controles fictícios. As
quatro observações válidas da Web não comprovam equivalência dos arquivos reais.
