// Casa Moreira for the screen stories (#2988), as a paired device reads it.
import farol from '../../frontend/src/ui/fixture-posters/tt9000101.svg?url'
import milagres from '../../frontend/src/ui/fixture-posters/tt9000601.svg?url'
import type { DrawnLink } from './household-enter-source'
import type { HouseholdHome } from './household-page'
import { QR } from './story-qr'
import { ORIGIN } from './story-you'

export const FAROL = {
  film: 'tt9000101',
  title: 'O Farol de Areia',
  year: 2012,
  poster: farol,
}
export const MILAGRES = {
  film: 'tt9000601',
  title: 'Milagres de Domingo',
  year: 2019,
  poster: milagres,
}

export const HOUSEHOLD: HouseholdHome = {
  household: 'casa-moreira',
  name: 'Casa Moreira',
  members: [
    { person: 'ana', name: 'Ana', owner: true },
    { person: 'iara', name: 'Iara', owner: true },
    { person: 'teo', name: 'Teo', owner: false },
  ],
  services: {
    chosen: [
      { id: 8, name: 'Netflix', logo: null },
      { id: 337, name: 'Disney+', logo: null },
    ],
  },
  collection: [
    { ...FAROL, format: 'disc' },
    { ...MILAGRES, format: 'file' },
    {
      film: 'tt9000301',
      title: 'Cais',
      year: 2008,
      poster: null,
      format: 'disc',
    },
  ],
  wanted: [{ ...MILAGRES, addedByName: 'Iara', addedOn: '2026-11-18' }],
  technical: {
    access: true,
    devices: 2,
    debrid: 'real-debrid',
    debridKeys: [{ service: 'real-debrid', plays: true }],
    deepl: true,
    openSubtitles: false,
  },
}

/** Its Link da Casa, with the QR's picture (#3206). */
export const LINK: DrawnLink = {
  url: `${ORIGIN}/entrar-na-casa#${'k'.repeat(43)}`,
  until: '26 nov 2026',
  qr: QR,
}
