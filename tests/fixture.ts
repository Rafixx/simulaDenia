import type { CoursesFile } from '../src/lib/coursesModel.ts';

const course = (Title: string, Date: string, id: string) => ({
  Title,
  For: 'Profesionales urgencias',
  Date,
  Link: `https://www.inscribirme.com/${id}`,
});

export const fixture: CoursesFile = {
  'SECCIÓN RCP': {
    Descripción: 'Entrena la reanimación.',
    BÁSICO: [
      course('RCP', '6 octubre 2026', 'basico1'),
      course('RCP', '24 noviembre 2026', 'basico2'),
    ],
  },
  'SECCIÓN TALLERES': {
    Descripción: 'Talleres prácticos.',
    TAQUIARRITMIAS: [course('TAQUIARRITMIAS', '30 septiembre 2026', 'taqui')],
    'TALLER "X-ABCDE"': [],
  },
  'SECCIÓN VÍA AÉREA': {
    Descripción: 'Vía aérea.',
    BÁSICA: [course('BÁSICA', '1 diciembre 2026', 'via')],
  },
};
