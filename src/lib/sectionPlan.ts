import { checkFormat, type ExamFormat, type FormatRow } from '../../supabase/functions/_shared/examFormats';

/**
 * Finds the subject of every question of an exam and the order of the real paper. No AI: the words of the question
 * decide, together with its neighbours, because a paper has the questions of one subject one after the other.
 */
export interface PlanQuestion {
  id: string; question_number: number; question_text: string; question_type?: string | null; marks: number; section_name?: string | null; subject?: string | null;
  option_a?: string | null; option_b?: string | null; option_c?: string | null; option_d?: string | null;
}
/** 'said': it already had this subject. 'words': its own words. 'near': the questions around it. 'you': the teacher chose. */
export type How = 'said' | 'words' | 'near' | 'you' | 'unsure';
export interface PlanItem { id: string; from: number; number: number; subject: string; how: How; changed: boolean }
export interface SectionPlan { items: PlanItem[]; rows: FormatRow[]; unsure: PlanItem[]; misfits: { type: string; numbers: number[] }[] }

const NAMES: [string, RegExp][] = [['Mathematics', /\bmath/i], ['Physics', /\bphy/i], ['Chemistry', /\bchem/i], ['Botany', /\bbotan/i], ['Zoology', /\bzoo/i]];
/** "PHYSICS Section B" gives Physics. "Section A" or "General" give nothing. */
/** "Biology" can be Botany or Zoology: the words of the question decide between the two. */
const isBiology = (q: PlanQuestion) => !subjectIn(q.subject) && !subjectIn(q.section_name) && /\bbio(?:logy)?\b/i.test(`${q.subject ?? ''} ${q.section_name ?? ''}`);
export const subjectIn = (label: string | null | undefined) => NAMES.find(([, r]) => r.test(label ?? ''))?.[0];

// [strong: two points for each different word, weak: one point]
const WORDS: Record<string, [RegExp, RegExp]> = {
  Mathematics: [
    /\\int\b|\\lim\b|\\binom|\\begin\{[bpv]?matrix|\bdeterminant|\bmatri(?:x|ces)\b|\binteg(?:er|ral|rat)\w*|\bdifferentiable|\bcontinuous at|\bquadratic|\broots? of|\bpolynomial|\beccentricity|\bparabola|\bellipse|\bhyperbola|\blatus|\btangents? to the (?:curve|circle|parabola|ellipse)|\bcoefficient of \$?x|\bbinomial|\barithmetic (?:progression|mean)|\bgeometric progression|\bA\.P\.|\bG\.P\.|\bprobability|\bpermutation|\bcombinations?\b|\bword formed|\bsum of the series|\bdomain of|\brange of the function|\brelation R\b|\breflexive|\bsymmetric and|\bbijective|\bone-one|\bonto\b|\bcomplex numbers?|\bargument of|\blocus|\bequation of (?:the )?(?:line|plane|circle|curve|pair)|\bvariance|\bstandard deviation|\bdirection cosines|\bcoplanar|\bunit vector|\barea (?:of the region|bounded|enclosed)|\bgeneral solution|\borthocentre|\bcircumcentre|\bcentroid|\bdy\/dx|\bnegation of|\btautology|\btruth value|\bcontrapositive|\bequivalence relation|\bshortest distance between|\bnumber of ways|\bno two (?:girls|boys|men|women)|\btwo digit|\bthree digit|\bdivisible by|\bremainder|\\tan\^\{?-1|\\sin\^\{?-1|\\cos\^\{?-1|\bdice?\b|\bcards? (?:is|are) drawn|\bballs? (?:is|are) drawn|\bmean of|\bmedian|\bcubic|\bcommon (?:ratio|difference)|\bnormal to the (?:curve|parabola|ellipse)|\bdifferential equation|\barea of the triangle|\bvertices|\bmodulus of|\\frac\{dy\}\{dx\}/gi,
    /\\sum|\\sin|\\cos|\\tan|\\log|\breal numbers?|\bfunctions?\b|\btriangle|\bcircle|\bvectors?\b|\bf\(x\)|\bmaximum value|\bdistinct|\bnumber of (?:ways|solutions|elements)|\bset\b/gi],
  Physics: [
    /\bvelocity|\baccelerat\w*|\bmomentum|\bfriction\w*|\btorque|\bmoment of inertia|\bprojectile|\bpulley|\bspring\b|\bkinetic energy|\bpotential energy|\bgravitational|\bsatellite|\bescape speed|\bcapacit(?:or|ance)\w*|\bresist(?:or|ance|ivity)\w*|\bgalvanometer|\bvoltmeter|\bammeter|\bmagnetic (?:field|flux|moment)|\binduct(?:or|ance)\w*|\belectric field|\bpoint charges?|\bGauss|\blens(?:es)?\b|\brefractive|\bprism|\binterference|\bdiffraction|\bfringes?\b|\bphotoelectric|\bwork function|\bde[- ]Broglie|\bhalf[- ]life|\bnucle(?:us|on)\w*|\bsemiconductor|\bdiode|\btransistor|\blogic gate|\bYoung'?s modulus|\bsurface tension|\bviscos\w*|\bBernoulli|\bterminal velocity|\bCarnot|\badiabatic|\bisothermal|\bsimple harmonic|\bpendulum|\bstanding wave|\borgan pipe|\bdoppler|\bblack ?body|\bdimensional formula|\bvernier|\bscrew gauge|\bcarrier wave|\bmodulat\w+|\bdropped from|\bthrown (?:vertically|horizontally|with)|\belongation|\bstress\b|\bstrain\b|\bequivalent (?:resistance|capacitance)|\bray of light|\bglass slab|\bmirror|\bfocal length|\bcritical angle|\bheat engine|\bsource and sink|\bBohr|\brms\b|\balternating (?:voltage|current)|\bpotential difference|\bbody of mass|\bforces? of|\bdimensions of|\bbanked|\bcoefficient of (?:friction|restitution|linear)|\binclined plane|\bangular|\bcentre of mass|\brigid|\brolls?\b|\bcollision|\belastic(?:ity)?|\bLCR|\bhalf wave|\bdrift|\bsolenoid|\btransformer|\bamplitude|\btime period|\bloudness|\bsound|\bideal gas|\bspecific heat|\bPlanck'?s? constant|\bphotons?\b|\bbinding energy|\bradioactive|\bdensity\b|\bbuoy\w*|\bbeats?\b/gi,
    /\bparticle|\bmass\b|\bforce|\bspeed|\benergy|\bcurrent|\bvoltage|\bbattery|\bcircuit|\bwavelength|\bfrequency|\btemperature|\bpressure|\bheat\b|\bcharge\b|\bblock\b|\bstring\b|\bwire\b|\bm\/s|\bms\^?\{?-1|\bN\/m\b|\bohm|\\Omega|\bpower\b|\bradius\b/gi],
  Chemistry: [
    /\bmol(?:e|es|ar|al|arity|ality)\b|\bpH\b|\bpK_?\{?a|\boxidation (?:state|number)|\bredox|\belectrode potential|\belectroly\w*|\bcatalyst|\breagent|\breactants?\b|\bcompounds?\b|\bhybridi[sz]ation|\borbitals?\b|\bbond (?:order|angle|length|energy)|\bionic|\bcovalent|\bligands?\b|\bcomplex(?:es)? \[|\bcoordination|\bIUPAC|\bisomer\w*|\benantiomer\w*|\balkanes?|\balkenes?|\balkynes?|\baldehydes?|\bketones?|\bcarboxylic|\bamines?\b|\bphenol|\balcohols?\b|\bbenzene|\baromatic|\bester\b|\bnucleophil\w*|\belectrophil\w*|\bSN ?[12]\b|\bGrignard|\bpolymer\w*|\bamino acids?|\benthalpy|\bGibbs|\bentropy|\bequilibrium constant|\bK_?\{?(?:c|p|sp|a|b)\}?\b|\bbuffer|\btitrat\w*|\bprecipitat\w*|\bsolubility|\bcolligative|\bosmotic|\bfirst[- ]order|\border of (?:the )?reaction|\brate constant|\bactivation energy|\bionisation|\bionization|\belectronegativ\w*|\belectron gain|\blanthan\w*|\bnoble gas|\bhalogen|\bcolloid\w*|\badsorption|\bore\b|\bmetallurg\w*|\\ce\{|\ballotrop\w*|\bozonolysis|\bSTP\b|\bboiling point|\bmelting point|\bunpaired electrons?|\bshape of|\bgeometry of|\bhydrides?|\boxides?\b|\bLucas|\bTollen'?s|\bFehling|\btest is used|\bacidic strength|\bbasic strength|\bprop[ae]ne|\bbut[ae]ne|\beth[ae]ne|\bmeth(?:ane|yl|anol)|\bethyl|\bacet\w+|\bglucose|\bsucrose|\brubber|\bpercha|\bnylon|\bquantum numbers?|\belectronic configuration|\bisoelectronic|\bdipole moment|\bvan't Hoff|\bfreezing point|\bconductivity of|\bmolar conduct\w*|\bcell potential|\bcorrosion|\bdehydration of|\bhydrolysis|\bmajor product|\[(?:Fe|Co|Ni|Cu|Cr|Mn|Pt|Ag|Zn|Ti)\b|\b(?:Fe|Cu|Cr|Mn|Co|Ni|Zn)\^\{?\d|\bCaCO|\bXeF|\bBF_?3|\bCCl_?4|\bequivalent weight|\batomic mass|\bactinoid|\bsulphuric|\bnitric|\bammonia|\b(?:NaOH|KOH|HCl|H_?2_?SO_?4|HNO_?3|KMnO_?4|K_?2_?Cr_?2_?O_?7|NH_?3|CO_?2|NaCl|CH_?3\w*|C_?6_?H_?\w+|PCl_?5|SO_?2|H_?2_?O|LiAlH_?4)\b/gi,
    /\breaction|\bproducts?\b|\belement\b|\bacid\w*|\bbase\b|\bsalt|\bsolution\b|\bgas\b|\bmolecul\w*|\batomic number|\bions?\b|\belectrons?\b|\bmetals?\b/gi],
  Botany: [
    /\bplants?\b|\bleaf|\bleaves\b|\broots?\b|\bstem\b|\bflowers?\w*|\bpollen|\bovule|\bembryo sac|\bseeds?\b|\bfruits?\b|\bxylem|\bphloem|\bstomata\w*|\btranspiration|\bphotosynthe\w*|\bchloroplast|\bchlorophyll|\bC_?4 (?:plants|cycle)|\bCalvin|\bauxins?|\bgibberellin\w*|\bcytokinin\w*|\babscisic|\bethylene|\balgae|\bfungi|\bbryophyt\w*|\bpteridophyt\w*|\bgymnosperm\w*|\bangiosperm\w*|\bMendel\w*|\binflorescence|\bfamily (?:Fabaceae|Solanaceae|Liliaceae)|\bcambium|\bmonocot\w*|\bdicot\w*|\bbacteriophage|\bRhizobium|\bnitrogen fixation|\bsuccession|\bxerophyt\w*|\bhydrophyt\w*|\bdouble fertili[sz]ation|\bendosperm|\bguard cells?|\bCasparian|\bPS II?\b|\bpigments?\b|\bcross between|\bdihybrid|\bmonohybrid|\bheterozygous|\bvascular|\bmeristem\w*|\bcotyledon\w*|\bcalyx|\bcorolla|\bandroecium|\bgynoecium|\bplacentation|\bphotoperiod\w*|\bvernali[sz]ation|\bmycorrhiza\w*|\blichen\w*|\bNostoc|\bbiofertili[sz]er|\bplasmolysis|\bguttation|\bspores?\b|\bgametophyte|\bsporophyte/gi,
    /\bcell wall|\bbacteri\w*|\bvirus\w*|\bmitosis|\bmeiosis|\bDNA\b|\bRNA\b|\bgenes?\b|\bplasmid|\bribosom\w*|\bspecies|\benzyme/gi],
  Zoology: [
    /\banimals?\b|\bhumans?\b|\bblood\b|\bheart|\bkidney|\bnephron|\burine|\bliver\b|\bstomach|\bintestin\w*|\bpancrea\w*|\binsulin|\bhormones?\b|\bpituitary|\bthyroid|\bneurons?\b|\bbrain|\bmuscles?\b|\bskelet\w*|\bbones?\b|\bsperm\w*|\bovary|\bovum|\buterus|\bplacenta|\bmenstrual|\bfoetus|\bantibod\w*|\bimmun\w*|\bAIDS\b|\bmalaria|\bPlasmodium|\bcockroach|\bPeriplaneta|\bfrog|\bearthworm|\bmollusc\w*|\barthropod\w*|\bchordat\w*|\bmammal\w*|\breptil\w*|\bamphibi\w*|\bannelid\w*|\bnematod\w*|\bprotozoa\w*|\bparasit\w*|\brespiratory|\blungs?\b|\balveol\w*|\bhaemoglobin|\bepitheli\w*|\bevolution|\bDarwin|\bbile\b|\btestosterone|\boestrogen|\bprogesterone|\bcervical|\bvertebra\w*|\bflame cells|\bexcretory|\bmalpighian|\bin man\b|\bsaliva\w*|\bpepsin|\btrypsin|\bdigesti\w+|\bcranial|\bspinal|\bretina|\bcochlea|\bcardiac|\bventricle|\batrium|\baort\w*|\blymph\w*|\bplatelets?|\berythrocyt\w*|\bleucocyt\w*|\bRBC|\bWBC|\bECG|\bjoints?\b|\bsarcomere|\bmyosin|\bactin\b|\bcoelom\w*|\bnotochord|\blarva\w*|\bmetamer\w*|\bcontracepti\w*|\bcorpus luteum|\bfilaria\w*|\btyphoid|\bfish\b|\bbirds?\b|\bsnake|\binsect/gi,
    /\bblood group|\btissue|\bdisease|\bvaccine|\bpopulation|\bspecies|\bchromosom\w*|\bsex-linked|\bgenes?\b/gi],
};

const different = (text: string, r: RegExp) => new Set((text.match(r) ?? []).map((w) => w.toLowerCase())).size;
const points = (text: string, subject: string) => { const w = WORDS[subject]; return w ? Math.min(8, 2 * different(text, w[0]) + different(text, w[1])) : 0; };

const LABEL = 20; // a subject that is written there beats every guess
const SWITCH = 3; // another subject than the question before needs this much more evidence

/** The best subject for each question, looking at all of them together. */
function subjectsFor(questions: PlanQuestion[], names: string[], again: boolean): { subject: string; how: How }[] {
  if (!questions.length) return [];
  const seen = questions.map((q) => {
    const label = again ? undefined : names.find((n) => n === (subjectIn(q.subject) ?? subjectIn(q.section_name)));
    const text = [q.question_text, q.option_a, q.option_b, q.option_c, q.option_d].filter(Boolean).join(' ');
    const bio = !again && isBiology(q);
    return { label, scores: names.map((n) => (n === label || (bio && (n === 'Botany' || n === 'Zoology')) ? LABEL : 0) + points(text, n)) };
  });
  // Viterbi: the highest sum of evidence minus the cost of changing the subject.
  let best = [...seen[0].scores];
  const back: number[][] = [];
  for (let i = 1; i < seen.length; i++) {
    const top = best.indexOf(Math.max(...best));
    const from = names.map((_, s) => (best[s] >= best[top] - SWITCH ? s : top));
    back.push(from);
    best = names.map((_, s) => seen[i].scores[s] + best[from[s]] - (from[s] === s ? 0 : SWITCH));
  }
  const path = [best.indexOf(Math.max(...best))];
  for (let i = back.length - 1; i >= 0; i--) path.unshift(back[i][path[0]]);

  return path.map((s, i) => {
    const { label, scores } = seen[i];
    const others = Math.max(0, ...scores.filter((_, n) => n !== s));
    if (label) return { subject: label, how: 'said' as const };
    if (scores[s] - others >= 2) return { subject: names[s], how: 'words' as const };
    // Its words do not say it, but the ones before and after it are clearly of this subject.
    const clear = (step: number) => {
      for (let n = i + step, far = 0; n >= 0 && n < path.length && far < 4; n += step, far++) {
        const o = seen[n], rest = Math.max(0, ...o.scores.filter((_, k) => k !== path[n]));
        if (o.scores[path[n]] - rest >= 2) return path[n] === s;
      }
      return null;
    };
    // On both sides, or on one side at the end of the paper.
    const near = scores[s] >= others && (clear(-1) ?? i === 0) && (clear(1) ?? i === path.length - 1);
    return { subject: names[s], how: near ? 'near' as const : 'unsure' as const };
  });
}

export function planSections(format: ExamFormat, all: PlanQuestion[], options: { order: boolean; again?: boolean; chosen?: Record<string, string> }): SectionPlan {
  const questions = [...all].sort((a, b) => a.question_number - b.question_number);
  const names = format.subjects.map((s) => s.name);
  const found = subjectsFor(questions, names, !!options.again)
    .map((f, i) => (options.chosen?.[questions[i].id] ? { subject: options.chosen[questions[i].id], how: 'you' as const } : f));

  // The marks the database will give: kept when the pattern has them for this type, otherwise the usual ones.
  const placed = questions.map((q, i) => {
    const type = q.question_type || 'MCQ';
    const parts = format.subjects.find((s) => s.name === found[i].subject)!.parts;
    let part = parts.findIndex((p) => p.type === type && p.marks === Number(q.marks));
    if (part < 0) part = parts.findIndex((p) => p.type === type);
    return { q, ...found[i], type, part, marks: part < 0 ? Number(q.marks) : parts[part].marks };
  });
  const sorted = options.order
    ? [...placed].sort((a, b) => names.indexOf(a.subject) - names.indexOf(b.subject) || (a.part < 0 ? 99 : a.part) - (b.part < 0 ? 99 : b.part) || a.q.question_number - b.q.question_number)
    : placed;
  const items = sorted.map((p, i): PlanItem => {
    const number = options.order ? i + 1 : p.q.question_number;
    return { id: p.q.id, from: p.q.question_number, number, subject: p.subject, how: p.how, changed: subjectIn(p.q.section_name) !== p.subject || subjectIn(p.q.subject) !== p.subject || number !== p.q.question_number };
  });
  const misfits = new Map<string, number[]>();
  sorted.forEach((p, i) => { if (p.part < 0) misfits.set(p.type, [...(misfits.get(p.type) ?? []), items[i].number]); });
  return {
    items,
    rows: checkFormat(format, placed.map((p) => ({ section_name: p.subject, question_type: p.type, marks: p.marks }))).rows,
    unsure: items.filter((i) => i.how === 'unsure'),
    misfits: [...misfits].map(([type, numbers]) => ({ type, numbers })),
  };
}
