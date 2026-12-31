/**
 * Chapter lists offered by the question generator. Suggestions only: any chapter can be typed.
 * Compare with the current official syllabus before a full mock test.
 */
const JEE: Record<string, string[]> = {
  Mathematics: ['Sets, relations and functions', 'Complex numbers and quadratic equations', 'Matrices and determinants', 'Permutations and combinations', 'Binomial theorem', 'Sequences and series', 'Limits, continuity and differentiability', 'Applications of derivatives', 'Indefinite and definite integrals', 'Area under curves', 'Differential equations', 'Straight lines and circles', 'Conic sections', 'Three dimensional geometry', 'Vector algebra', 'Statistics and probability', 'Trigonometry and inverse trigonometry'],
  Physics: ['Units and measurements', 'Kinematics', 'Laws of motion', 'Work, energy and power', 'Rotational motion', 'Gravitation', 'Properties of solids and liquids', 'Thermodynamics', 'Kinetic theory of gases', 'Oscillations and waves', 'Electrostatics', 'Current electricity', 'Magnetic effects of current and magnetism', 'Electromagnetic induction and alternating currents', 'Electromagnetic waves', 'Ray and wave optics', 'Dual nature of matter and radiation', 'Atoms and nuclei', 'Electronic devices'],
  Chemistry: ['Basic concepts and stoichiometry', 'Atomic structure', 'Chemical bonding and molecular structure', 'Chemical thermodynamics', 'Solutions', 'Equilibrium', 'Redox reactions and electrochemistry', 'Chemical kinetics', 'Periodic properties', 'p-block elements', 'd- and f-block elements', 'Coordination compounds', 'Organic chemistry: basic principles', 'Hydrocarbons', 'Haloalkanes and haloarenes', 'Alcohols, phenols and ethers', 'Aldehydes, ketones and carboxylic acids', 'Amines', 'Biomolecules'],
};
const EAPCET: Record<string, string[]> = {
  Mathematics: ['Functions', 'Mathematical induction', 'Matrices', 'Complex numbers and De Moivre\'s theorem', 'Quadratic expressions', 'Theory of equations', 'Permutations and combinations', 'Binomial theorem', 'Partial fractions', 'Addition and product of vectors', 'Trigonometric ratios and transformations', 'Trigonometric equations', 'Inverse trigonometric functions', 'Hyperbolic functions', 'Properties of triangles', 'Measures of dispersion', 'Probability', 'Random variables and distributions', 'Locus and transformation of axes', 'Straight line', 'Pair of straight lines', 'Circle and system of circles', 'Parabola', 'Ellipse and hyperbola', 'Three dimensional geometry', 'Limits and continuity', 'Differentiation', 'Applications of derivatives', 'Integration', 'Definite integrals', 'Differential equations'],
  Physics: JEE.Physics,
  Chemistry: [...JEE.Chemistry, 'States of matter', 'Hydrogen and s-block elements', 'Solid state', 'Surface chemistry', 'Metallurgy', 'Polymers', 'Chemistry in everyday life', 'Environmental chemistry'],
  Botany: ['Diversity in the living world', 'Biological classification', 'Plant kingdom', 'Morphology of flowering plants', 'Reproduction in flowering plants', 'Taxonomy of angiosperms', 'Cell: the unit of life', 'Biomolecules', 'Cell cycle and cell division', 'Anatomy of flowering plants', 'Ecological adaptations and succession', 'Transport in plants', 'Mineral nutrition', 'Enzymes', 'Photosynthesis', 'Respiration of plants', 'Plant growth and development', 'Microbiology: bacteria and viruses', 'Principles of inheritance', 'Molecular basis of inheritance', 'Biotechnology', 'Plant breeding and microbes in human welfare'],
  Zoology: ['Diversity of the living world', 'Structural organisation in animals', 'Animal diversity: invertebrates', 'Animal diversity: chordates', 'Locomotion and reproduction in protozoa', 'Biology and human welfare', 'Cockroach', 'Ecology and environment', 'Digestion and absorption', 'Breathing and exchange of gases', 'Body fluids and circulation', 'Excretory products and elimination', 'Muscular and skeletal system', 'Neural control and coordination', 'Endocrine system', 'Immune system', 'Human reproduction', 'Reproductive health', 'Genetics', 'Organic evolution', 'Applied biology'],
};
/** Physics and Chemistry are nearly those of JEE Main. Botany and Zoology follow the chapters of the NCERT books. */
const NEET: Record<string, string[]> = {
  Physics: [...JEE.Physics, 'Experimental skills'],
  Chemistry: [...JEE.Chemistry, 'Organic compounds with nitrogen', 'Purification and analysis of organic compounds', 'Principles of practical chemistry'],
  Botany: ['The living world', 'Biological classification', 'Plant kingdom', 'Morphology of flowering plants', 'Anatomy of flowering plants', 'Cell: the unit of life', 'Cell cycle and cell division', 'Photosynthesis in higher plants', 'Respiration in plants', 'Plant growth and development', 'Sexual reproduction in flowering plants', 'Principles of inheritance and variation', 'Molecular basis of inheritance', 'Microbes in human welfare', 'Organisms and populations', 'Ecosystem', 'Biodiversity and conservation'],
  Zoology: ['Animal kingdom', 'Structural organisation in animals', 'Biomolecules', 'Breathing and exchange of gases', 'Body fluids and circulation', 'Excretory products and their elimination', 'Locomotion and movement', 'Neural control and coordination', 'Chemical coordination and integration', 'Human reproduction', 'Reproductive health', 'Evolution', 'Human health and disease', 'Biotechnology: principles and processes', 'Biotechnology and its applications'],
};

export function chaptersFor(formatId: string | null | undefined, subject: string): string[] {
  const list = formatId?.includes('eapcet') ? EAPCET : formatId === 'neet' ? NEET : JEE;
  const key = /^math/i.test(subject.trim()) ? 'Mathematics' : subject.trim();
  return list[key] ?? EAPCET[key] ?? [];
}

/** Where the exam bodies publish their own papers. */
export const OFFICIAL_PAPERS = [
  { name: 'JEE Advanced papers', url: 'https://jeeadv.ac.in/archive.html' },
  { name: 'JEE Main papers', url: 'https://jeemain.nta.nic.in/document-category/archive/' },
  { name: 'NEET papers', url: 'https://neet.nta.nic.in/document-category/archive/' },
  { name: 'AP EAPCET', url: 'https://cets.apsche.ap.gov.in/EAPCET' },
  { name: 'TG EAPCET', url: 'https://eapcet.tgche.ac.in/' },
];
