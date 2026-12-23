// ==UserScript==
// @name         WHO page regrouper
// @namespace    who-regroup
// @version      0.1.4
// @description  Rearranges the open WHO tumour page into small labelled groups, word for word. Nothing is saved or sent.
// @match        https://tumourclassification.iarc.who.int/*
// @run-at       document-idle
// @inject-into  content
// @grant        none
// @noframes
// @updateURL    https://raw.githubusercontent.com/mabishekc7-cloud/Sticker-Browser/main/who-regroup/who-regroup.meta.js
// @downloadURL  https://raw.githubusercontent.com/mabishekc7-cloud/Sticker-Browser/main/who-regroup/who-regroup.user.js
// ==/UserScript==
(() => {
'use strict';
/* ---------- ENGINE: splits text into sentences and decides groups. Never changes a character. ---------- */
const Engine = (() => {
  // ----- sentence splitting. When unsure, do NOT split: a long line is harmless, a wrong cut is not.
  const ABBR = /(?:^|[\s(\[/–-])(?:e\.g|i\.e|etc|vs|v|cf|ca|approx|al|figs?|no|nos|dr|prof|st|sp|spp|subsp|var|resp|incl|refs?|eds?|vol|pp?|chr|max|min|mr|mrs|ms|inc|syn|viz|a\.k\.a|[A-Z])\.$/i;
  const LOWER_START = /^(?:p\d|c-|m?iR|mTOR|t\(|del\(|inv\(|i\(|dup\(|der\(|h[A-Z]|n[A-Z]|c[A-Z]|α|β|γ)/;
  function sentenceCuts(t) {
    const cuts = [];
    const re = /[.?!][)\]”’"']*(?:\s*\[[\d,;–\-\s]+\])?(\s+)/g;
    let m;
    while ((m = re.exec(t))) {
      const end = m.index + m[0].length;
      const next = t.slice(end, end + 12);
      if (!next) continue;
      const before = t.slice(Math.max(0, m.index - 14), m.index + 1);
      if (t[m.index] === '.' && ABBR.test(before)) {
        // a single capital can really end a sentence ("hepatitis B. The ..."), but only cut when the next word is a clear opener
        const single = /[\s(\-–][A-Z]\.$/.test(before);
        const etc = /etc\.$/i.test(before);
        if (!((single || etc) && /^(?:The|These|This|In|It|They|A|An|However|Most|Some|Other|Rare|Patients|Tumours?)\s/.test(t.slice(end, end + 14)))) continue;
      }
      if (!/^["“‘'(\[]*[A-Z0-9À-ÞΑ-Ω]/.test(next) && !LOWER_START.test(next)) continue;
      // do not cut inside brackets
      const open = (t.slice(cuts.length ? cuts[cuts.length - 1] : 0, end).match(/[([]/g) || []).length;
      const close = (t.slice(cuts.length ? cuts[cuts.length - 1] : 0, end).match(/[)\]]/g) || []).length;
      if (open > close) continue;
      cuts.push(end);
    }
    return cuts;
  }
  function split(t) {
    const c = [0, ...sentenceCuts(t), t.length], out = [];
    for (let i = 0; i + 1 < c.length; i++) if (c[i + 1] > c[i]) out.push([c[i], c[i + 1]]);
    return out;
  }

  // ----- concept groups: [id, label, colour family, regex]
  const G = {
    // epidemiology
    freq:   ['How common', 'num', /\b(incidence|prevalen\w+|account(?:s|ed|ing)? for|represent(?:s|ed|ing)? (?:approximately|about|~|<|>|\d)|uncommon|rare(?:st)?|very rare|exceedingly rare|(?:most|least) common (?:tumou?r|neoplasm|type|subtype|malignan\w+|cancer|sarcoma|carcinoma|lymphoma)|cases (?:have been )?(?:reported|described)|per (?:100 ?000|million)|new cases|constitut\w+|compris\w+ (?:approximately|about|~|<|>|\d)|frequency)\b/gi],
    age:    ['Age', 'num', /\b(age[sd]?|aged|years?|months?|decades?|child(?:ren|hood)?|infan\w+|adolescen\w+|adults?|elderly|neonat\w+|newborns?|congenital|p(?:a)?ediatric|young(?:er)?|older|median age|mean age|postmenopausal|premenopausal|perimenopausal|puberty)\b/gi],
    sex:    ['Sex', 'num', /\b(males?|females?|men|women|boys|girls|sex(?:es)?|M:F|F:M|gender|male-to-female|female-to-male)\b/gi],
    geo:    ['Geography and ethnicity', 'num', /\b(geograph\w+|ethnic\w*|rac(?:e|ial)|countr(?:y|ies)|Asian?|Africa\w*|Europe\w*|Americas?n?|Japan\w*|Chin(?:a|ese)|Hispanic|Black|White|regions? of the world|worldwide|global\w*|endemic|populations?|high-income|low-income)\b/g],
    // site
    site:   ['Site', 'site', /\b(locali[sz]\w+|located|locations?|sites?|arises? (?:in|from|within|at)|occurs? (?:in|at|within|anywhere)|involv(?:e|es|ed|ement|ing)|affect(?:s|ed)?|most common(?:ly)? (?:in|site|location)|predilection|head and neck|extremit\w+|trunk|limbs?|lobes?|quadrant|bilateral\w*|unilateral\w*|multifocal\w*|multicentric\w*|extranodal|anatomical)\b/gi],
    // clinical
    symp:   ['Symptoms and signs', 'clin', /\b(symptom\w*|present(?:s|ed|ing|ation)? (?:with|as)|presentation|signs?|pain(?:ful|less)?|mass|swelling|bleeding|ha?ematuria|fever|weight loss|cough|dysp\w+|headaches?|seizures?|nausea|vomiting|palpable|nodules?|asymptomatic|incidental\w*|obstruct\w+|lymphadenopathy|discharge|fatigue|vision|visual|ulcer\w*|itch\w*|prurit\w+|jaundice)\b/gi],
    imaging:['Imaging', 'clin', /\b(imaging|MRI|CT|PET|ultraso\w+|sonogra\w+|radiogra\w+|radiolog\w+|mammogra\w+|X-ray|T1|T2|T[12]-weighted|hyperintens\w+|hypointens\w+|enhanc(?:es|ement|ing)|echogenic|hypoechoic|FDG|scintigra\w+|endoscop\w+|colonoscop\w+|dermoscop\w+|lytic|contrast-enhanc\w+)\b/g],
    lab:    ['Blood and laboratory tests', 'clin', /\b(serum|plasma|blood (?:count|levels?|tests?)|elevated|LDH|AFP|CA-?125|CA ?19-9|CEA levels?|PSA|calcitonin levels?|hormone levels?|hypercalc\w+|hypoglyc\w+|anaemia|cytopeni\w+|leukocytosis|eosinophilia|paraprotein)\b/g],
    synd:   ['Syndromes and inherited risk', 'gene', /\b(syndromes?|hereditary|inherited|germline|familial|family history|autosomal|predispos\w+|Lynch|Li[–-]Fraumeni|neurofibromatosis|von Hippel|Cowden|Peutz|MEN ?[12]|NF[12] syndrome|carriers?|constitutional|genetic susceptibility)\b/g],
    cause:  ['Causes and risk factors', 'cause', /\b(risks?|risk factors?|expos\w+|smok\w+|tobacco|alcohol|obes\w+|radiation|radiotherapy-induced|irradiat\w+|UV|ultraviolet|sun|asbestos|diet\w*|chronic inflammation|immunosuppress\w+|immunodefici\w+|transplant\w*|(?:a)?etiolog\w+|cause[sd]? by|unknown|carcinogen\w*|occupation\w*|sporadic|trauma)\b/g],
    infect: ['Viruses and infection', 'cause', /\b(virus\w*|viral|HPV\d*|EBV|HHV-?8|KSHV|HIV|HTLV|hepatitis|Helicobacter|H\. pylori|MCPyV|polyomavirus|infect\w+|bacteri\w+|Epstein|papillomavirus)\b/g],
    // pathogenesis
    origin: ['Cell of origin and precursor', 'gene', /\b(cells? of origin|histogenesis|origin(?:ate|ates|ating)?|derived? from|precursor\w*|progenitor\w*|stem cells?|arises? (?:de novo|from)|progress(?:es|ion) (?:from|to)|transform(?:s|ation|ed)|postulated|hypothesi[sz]ed|multistep|adenoma[–-]carcinoma|normal counterpart|differentiat(?:e|ion) (?:toward|along)\w*)\b/gi],
    fusion: ['Gene fusions and translocations', 'gene', /(::|\bgene fusions?\b|\bfusions\b|\bfusions? (?:genes?|products?|transcripts?|proteins?|oncogenes?|partners?|of [A-Z0-9]{3,}|involving)\b|\bfusion[- ](?:positive|negative|driven)\b|\btranslocations?\b|\brearrange\w*\b|\bt\(\d|\bfusion partners?\b|\binv\(|\bbreakpoints?\b|\bchimeric\b)/gi],
    mut:    ['Gene mutations', 'gene', /\b(mutat\w+|variants? in|pathogenic variants?|missense|truncating|frameshift|loss-of-function|gain-of-function|activating|inactivat\w+|hotspot|codons?|exons?|alterations? (?:in|of)|p\.[A-Z]\w*\d+\w*|homozygous deletions?|biallelic|wildtype|genes?|variants?|allel\w+|tumou?r mutation burden|TMB|microsatellite|MSI|mismatch repair)\b/g],
    chrom:  ['Chromosome changes', 'gene', /(\bchromosom\w+|\bcopy[- ]number\b|\bploid\w*|\baneuploid\w*|\bdiploid\b|\bnear-(?:haploid|triploid|diploid|tetraploid)\w*|\bkaryotyp\w+|\bamplifi\w+|\bmonosomy\b|\btrisomy\b|\bgains? (?:of|in|at)\b|\bloss(?:es)? (?:of (?:chromosome|\d)|at \d|of heterozygosity)|\bLOH\b|\b\d{1,2}[pq]\d*(?:\.\d+)?\b|\bdeletions? (?:of|at|in)\b)/gi],
    path:   ['Pathways and expression', 'gene', /\b(pathways?|signall?ing|MAPK|PI3K|mTOR|AKT|WNT|hedgehog|NOTCH|TGF|JAK|STAT\d?|NF-κB|transcription\w*|overexpress\w+|upregulat\w+|downregulat\w+|gene expression|expression profil\w+|methylat\w+|epigenetic\w*|chromatin remodel\w+|microRNAs?|angiogen\w+|microenvironment|cell cycle|apopto(?:sis|tic) (?:pathway|resistance))\b/gi],
    test:   ['Tests to use', 'gene', /\b(FISH|ISH|in situ hybridi[sz]ation|RT-PCR|PCR|sequenc\w+|NGS|molecular (?:testing|analysis|confirmation|studies)|methylation (?:profiling|array)|break-apart|detected by|testing|assays?|not (?:required|necessary|needed)|helpful|useful|confirm\w*|surrogate)\b/g],
    // macroscopy
    size:   ['Size', 'num', /(\b\d+(?:\.\d+)?(?:\s?[–-]\s?\d+(?:\.\d+)?)?\s?(?:mm|cm|kg|g)\b|\b(?:sizes?|diameters?|largest dimension|greatest dimension|measur(?:e|es|ing)|weigh\w*)\b)/gi],
    shape:  ['Shape and borders', 'look', /\b(well[- ](?:circumscribed|demarcated|defined|delineated)|circumscribed|demarcated|encapsulat\w+|unencapsulated|capsul\w+|ill-defined|poorly (?:defined|circumscribed|demarcated)|infiltrat\w+|borders?|margins?|lobulated|multinodular|nodular|polypoid|exophytic|endophytic|pedunculated|sessile|flat|plaque\w*|fungating|ulcerat\w+|papillary|verrucous|pushing|sharply)\b/gi],
    cut:    ['Cut surface and colour', 'look', /\b(cut (?:surfaces?|sections?)|white|whitish|grey\w*|gr[ae]y|tan|yellow\w*|brown\w*|red\w*|pink\w*|blue|black|firm|soft|hard|rubbery|gelatinous|fleshy|friable|gritty|colou?r\w*|consistency|whorled|mucoid|glistening|cystic|cysts?|solid|ha?emorrhag\w+|necro\w+|calcifi\w+)\b/gi],
    // histology
    arch:   ['Architecture and growth pattern', 'look', /\b(architectur\w+|patterns?|growth|arranged|arrangement|sheets?|nests?|nested|cords?|trabecula\w*|glandular|glands?|tubul\w+|tubules?|papilla\w*|micropapillary|cribriform|solid|fascic\w+|storiform|whorl\w*|rosettes?|pseudorosettes?|follic\w+|acinar|acini|lobul\w+|nodular|diffuse|palisad\w+|biphasic|cellularity|hypercellular|hypocellular|infiltrat\w+|circumscribed|invasive|invasion|zonation|epidermotropi\w+|pagetoid|composed of|consists? of)\b/gi],
    cell:   ['Cells and cytoplasm', 'look', /\b(cytoplasm\w*|eosinophilic|amphophilic|basophilic|clear cells?|vacuol\w+|granular cytoplasm|cell borders?|epithelioid|spindle\w*|polygonal|cuboidal|columnar|plasmacytoid|rhabdoid|signet[- ]ring|giant cells?|multinucleate\w*|oncocyt\w+|monomorphic|monotonous|pleomorphi\w+|small cells?|large cells?|round cells?|cells (?:are|have|show|with)|inclusions?|squam\w+|keratini[sz]\w+|pigment\w*|melanin)\b/gi],
    nuc:    ['Nuclei', 'look', /\b(nucle(?:us|i|ar|oli|olus|olar)|chromatin|hyperchroma\w+|vesicular|nuclear grooves?|grooves|pseudoinclusions?|N:C|nuclear-to-cytoplasmic|atypia|anaplas\w+|binucleat\w+)\b/gi],
    mit:    ['Mitoses, necrosis and Ki-67', 'num', /\b(mitos[ei]s|mitotic\w*|necro(?:sis|tic)|Ki-?67|proliferati(?:on|ve) (?:index|activity|rate)|apopto(?:sis|tic)|ha?emorrhag\w+|per (?:10 )?(?:HPFs?|high-power)|\/ ?(?:10 )?(?:HPF|mm²|mm2))/gi],
    strom:  ['Stroma, vessels and background', 'look', /\b(strom\w+|vessels?|vascula\w*|vasculature|capillar\w+|ha?emangiopericyt\w+|collagen\w*|fibro(?:sis|us|tic)|desmoplas\w+|myxoid|mucin\w*|mucinous|hyalini[sz]\w+|hyaline|sclero\w+|oedema\w*|edema\w*|calcifi\w+|psammoma|ossifi\w+|osteoid|cartilag\w+|inflammat\w+|lymphocyt\w*|plasma cells?|histiocyt\w*|macrophages?|eosinophils|neutrophils|matrix|septa\w*|background|amyloid|siderophages?|adipo\w+|fat)\b/gi],
    ihc:    ['Immunostains', 'ihc', /\b(immuno(?:histochem\w+|reactiv\w+|positiv\w+|stain\w*|phenotyp\w+|express\w+|negativ\w+|label\w+)|stain(?:s|ed|ing)?|positiv\w+|negativ\w+|express(?:es|ed|ion|ing)?|keratins?|cytokeratins?|CK\d+|AE1|CAM5\.2|EMA|vimentin|S100|SOX\d+|CD\d+\w*|[Dd]esmin|SMA|[Aa]ctin|ERG|[Mm]yogenin|MYOD1|[Mm]yoglobin|caldesmon|inhibin|SF1|thyroglobulin|calcitonin|gastrin|insulin|somatostatin|NKX\d-\d|PSA|PRAME|TLE1|MDM2|CDK4|STAT6|DOG1|KIT|TFE3|HNF1B|ALK|Pankeratins?|synaptophysin|chromogranin|TTF1|PAX\d|GATA3|p63|p40|p53|p16|ER|PR|HER2|MUC\d\w*|CDX2|INSM1|BCL\d|MUM1|TdT|MIC2|GFAP|OLIG2|HMB45|melan-A|calretinin|WT1|INI1|SMARCB1|SMARCA4|H3K27me3)\b/g],
    spec:   ['Special stains', 'ihc', /\b(PAS\w*|periodic acid|Alcian|mucicarmine|reticulin|trichrome|Congo red|Masson|Fontana|Giemsa|Ziehl|Grocott|silver stain\w*|special stains?|diastase|histochemical\w*)\b/g],
    em:     ['Electron microscopy', 'ihc', /\b(electron microscop\w+|ultrastructur\w+|desmosomes?|microvilli|tonofilaments|dense-core|neurosecretory granules|Birbeck|melanosomes?|basal lamina|organelles|endoplasmic reticulum|intermediate filaments)\b/gi],
    ddx:    ['What to tell it apart from', 'ddx', /\b(differential diagnos[ei]s|distinguish\w*|distinction|differentiat(?:e|ed|ing) (?:from|between)|mimic\w*|resembl\w+|mistaken|confused|misdiagnos\w+|separat(?:e|ed|ing) from|must be excluded|exclu(?:de|sion|ded)|unlike|in contrast (?:to|with)|overlap\w*|versus)\b/gi],
    grade:  ['Grade', 'num', /\b(grad(?:e[sd]?|ing)|low-grade|high-grade|intermediate-grade|G[123]|FNCLCC|Nottingham|Gleason|well[- ]differentiated|moderately differentiated|poorly differentiated|WHO grade)\b/gi],
    stage:  ['Stage', 'num', /\b(stag(?:e[sd]?|ing)|TNM|UICC|AJCC|FIGO|pT\w*|pN\w*|Ann Arbor|Lugano|(?:T|N|M)[0-4][a-c]?|depth of invasion|lymph node (?:status|involvement))\b/g],
    // outcome
    surv:   ['Survival', 'out', /\b(surviv\w+|mortality|fatal|deaths?|die[ds]?|dying|overall survival|disease-specific|\d+-year|prognos[ie]s|outcomes?|benign|indolent|aggressive|favou?rable|unfavou?rable|poor|excellent|cured?|curative|clinical course)\b/gi],
    recur:  ['Recurrence', 'out', /\b(recur\w*|relaps\w+|local(?:ly)? (?:recur\w+|control)|persisten\w+|regress\w*|incomplete(?:ly)? (?:excis\w+|resect\w+))\b/gi],
    mets:   ['Spread and metastasis', 'out', /\b(metasta\w+|spread\w*|disseminat\w+|lymph nodes?|nodal|extension|distant|lymphovascular|perineural|peritoneal|malignant transformation|bone marrow involvement|seeding)\b/gi],
    factor: ['What changes the outcome', 'out', /\b(prognostic(?:ally)?|predict\w*|associated with (?:a )?(?:poor\w*|worse|better|favou?rable|improved|shorter|longer|adverse|increased|decreased|higher|lower)|adverse|independent|risk stratif\w+|correlat\w+|worse|better)\b/gi],
    treat:  ['Treatment', 'out', /\b(treat(?:ed|ment|ments)?|therap\w+|chemotherap\w+|radiotherap\w+|surg\w+|resect\w+|excis\w+|inhibitors?|targeted|imatinib|trastuzumab|immunotherap\w+|respon(?:d|se|sive|ds)|adjuvant|neoadjuvant|manage\w+|refractory|resistan\w+)\b/gi],
    // cytology
    smear:  ['Smear pattern and background', 'look', /\b(smears?|aspirates?|FNA|fine-needle|cellular|clusters?|singly|dispersed|discohesive|dyscohesive|cohesive|groups|background|effusions?|preparations?|imprints?|liquid-based|scrap\w+|brush\w+|washings?)\b/gi],
    defn:   ['Definition and naming', 'name', /\b(defined (?:as|by)|definition|termed|terminology|synonym\w*|previously (?:called|known|classified|termed)|formerly|classif\w+|categor\w+|entity|designat\w+|not recommended|acceptable|subtypes?|variants?)\b/gi],
  };
  // groups allowed in each WHO section (order = tie-break)
  const SEC = [
    [/^definition/i, []],
    [/^(icd|related term|essential|desirable|diagnostic criteria|staging|authors?)/i, null], // coding, criteria and staging keep WHO's order: their AND/OR logic must not move
    [/^subtype/i, null],
    [/introduction|foreword|how to cite|editorial|dataset/i, null], // running prose: one sentence per line, WHO's order
    [/^locali[sz]ation/i, ['mets','freq','sex','age','site']],
    [/^clinical/i, ['imaging','lab','synd','symp','site','age','sex','freq','recur','mets','treat','surv']],
    [/^imaging/i, ['imaging','symp','site','size']],
    [/^epidemiology/i, ['sex','geo','synd','freq','age','site','cause','infect','surv']],
    [/^(a)?etiology/i, ['infect','synd','cause','fusion','mut','chrom','path','origin','geo','age']],
    [/^pathogenesis/i, ['fusion','chrom','mut','path','origin','infect','synd','cause','surv']],
    [/^macroscopic|^gross/i, ['size','cut','shape','site']],
    [/^(histopathology|microscop)/i, ['em','ihc','spec','ddx','mit','grade','nuc','strom','arch','cell','fusion','mut','mets','size','defn']],
    [/^(immuno|special stain|electron micro)/i, ['spec','em','ddx','ihc','mit','fusion','mut']],
    [/^cytology|^cytopath/i, ['ihc','ddx','mit','nuc','smear','cell','strom','test']],
    [/^diagnostic molecular/i, ['fusion','chrom','mut','path','ihc','ddx','test','synd','infect']],
    [/^differential/i, ['ihc','fusion','mut','ddx','nuc','mit','arch','cell','strom']],
    [/^grading/i, ['grade','mit','nuc','arch','surv']],
    [/^prognosis/i, ['treat','recur','mets','factor','stage','grade','surv','fusion','mut','ihc','age','site','size']],
  ];
  const ALL = ['fusion','chrom','mut','path','ihc','spec','em','imaging','infect','synd','cause','origin','sex','geo','freq','age','site','symp','size','mit','nuc','strom','arch','cell','grade','stage','treat','recur','mets','factor','surv','ddx','test','smear','defn'];
  // small nudges: general words weigh less than specific ones
  const W = { site:.8, arch:.8, cell:.9, cut:.9, surv:.9, freq:.9, defn:.6, ddx:1.3, test:.8, symp:.9, fusion:1.5, imaging:1.2, em:1.6, spec:1.2, mit:1.3, nuc:1.1, recur:1.2, mets:1.05, factor:1.05, treat:1, path:.9, age:.95, sex:1.35, synd:1.2, infect:1.2, size:1.3, stage:.9, grade:.9, geo:1.1 };

  // a sentence that leans on the one before it
  const LEAN = /^\s*[("“]*(?:(?:See|These|This|Those|That|Such|It|Its|They|Their|Both(?! (?:sexes|genders|males|men))|Others?|Another|He|She|Here|There(?:after|fore)|The (?:latter|former|same|remaining|remainder|other|others|rest|second|third|two|three|above)|(?:Some|Many|Most|Few|None|All|Each|Either|Neither|Half|One|Two|Several|Any) of (?:these|them|those|which)|(?:In|Of|Among|For|With|Within|From|By|At|Despite|Unlike|Because of|Due to|As a result of|In addition to|Apart from|Besides) (?:these|this|such|those|them|that|both|the latter|the former|either)|However|Nevertheless|Nonetheless|Conversely|Similarly|Likewise|By contrast|In contrast|On the other hand|Alternatively|Instead|Otherwise|Thus|Hence|Consequently|Accordingly|As a result|Rather|Indeed|Specifically|In particular|For (?:example|instance)|In such|In this|If so|When (?:present|this|these|they|it)|Yet|But|And|Or|Even so|Elsewhere|Less (?:commonly|frequently|often)|More (?:rarely|commonly|frequently|often)|Occasionally|Sometimes|Rarely|Rare cases|Subsequently|Then|Also))\b/;
  // leaning only on the tumour in general, so it can safely stand in another group
  const LEAN_GENERIC = /^\s*(?:These|This|The)\s+(?:tumou?rs?|lesions?|neoplasms?|entity|entities|disease|carcinomas?|sarcomas?|lymphomas?|adenomas?)\b|^\s*(?:It|They|Its|Their)\b|^\s*(?:Rarely|Occasionally|Sometimes|Rare cases)\b/;
  const SUBSET = /\b(some|subsets?|few|rare(?:ly)?|occasional\w*|minority|majority|most|\d+(?:\.\d+)?%|certain|one|two|three|either|cases? with|other|another|when|if|several|many|in contrast|unlike|half|patients?|syndrome)\b/i;

  const secGroups = title => { for (const [re, g] of SEC) if (re.test(title.trim())) return g; return ALL; };

  function hits(text, id) {
    const re = new RegExp(G[id][2].source, G[id][2].flags), out = []; let m;
    while ((m = re.exec(text))) { if (!m[0]) { re.lastIndex++; continue; } out.push([m.index, m.index + m[0].length]); }
    return out;
  }
  function score(text, ids) {
    let best = null; const n = text.length || 1;
    ids.forEach((id, k) => {
      const h = hits(text, id); if (!h.length) return;
      const seen = new Set(); let s = 0;
      for (const [a, b] of h) { const w = text.slice(a, b).toLowerCase(); const f = seen.has(w) ? .25 : 1; seen.add(w); s += f * (a / n < .35 ? 1.6 : 1); }
      s = Math.min(s, 6) * (W[id] || 1) - k * .001;
      if (id === 'ddx' && /differential diagnos/i.test(text)) s += 5;
      if (!best || s > best.s) best = { id, s, h };
    });
    return best;
  }
  // in these sections nearly every sentence is about one thing
  const dflt = title => /^locali[sz]/i.test(title) ? { id: 'site', h: [] } : /^imaging/i.test(title) ? { id: 'imaging', h: [] } : null;
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // subtype names taken from the page itself (its Subtype(s) section and its own sub-headings)
  function subtypeNames(list, entity) {
    const out = new Map();
    for (let raw of list) for (let s of raw.split(/[;\n]|,(?! ?(?:NOS|not otherwise))/)) {
      s = s.replace(/^\s*(?:subtypes?|variants?)\s*:?/i, '').replace(/\([^)]*\)/g, '').replace(/^\s*and\s+/, '').trim().replace(/[.\s]+$/, '');
      if (s.length < 4 || s.length > 90 || /^(none|not |see |unknown)/i.test(s)) continue;
      const keys = new Set([s]);
      // "myxoid liposarcoma" is also written "myxoid": keep a short form only when it is two+ words or clearly unusual
      const tail = entity && entity.toLowerCase().split(/\s+/).pop();
      const short = tail && s.toLowerCase().endsWith(' ' + tail) ? s.slice(0, -tail.length - 1).trim() : null;
      if (short && short.length > 6) keys.add(short + ' subtype').add(short + ' type').add(short + ' variant').add(short + ' tumours');
      if (entity && s.toLowerCase() === entity.toLowerCase()) continue;
      out.set(s, new RegExp('\\b(?:' + [...keys].map(esc).join('|') + ')s?\\b', 'i'));
    }
    return out;
  }

  /* items: [{text, para}] in page order. Returns same-length array of {g, label, fam, lean, marks} */
  function assign(title, items, subs) {
    const ids = secGroups(title); if (ids === null) return items.map(() => ({ g: 'plain', label: '', fam: 'none', lean: false, marks: [] }));
    const use = ids.length ? ids : ['defn'];
    const res = [];
    let headGeneral = false;
    items.forEach((it, i) => {
      const t = it.text; let r = null;
      const prev = res[i - 1], sameP = prev && items[i - 1].para === it.para;
      let lean = LEAN.test(t) && sameP;
      if (lean && LEAN_GENERIC.test(t) && headGeneral && !SUBSET.test(items[i - 1].text)) lean = false;
      let sub = null;
      if (subs && !lean) { const found = []; for (const [name, re] of subs) { const m = re.exec(t); if (m) found.push([m.index, name, m[0].length]); }
        const longest = found.filter(f => !found.some(o => o !== f && o[1].length > f[1].length && o[1].toLowerCase().includes(f[1].toLowerCase())));
        if (longest.length === 1 && longest[0][0] < Math.max(60, t.length * .45)) sub = longest[0]; }
      const b = ids.length ? score(t, use) || dflt(title) || score(t, ALL) : null;
      if (lean) r = { ...prev, lean: true, marks: b && b.id === prev.g ? b.h : [] };
      else if (sub) r = { g: 'sub:' + sub[1].toLowerCase(), label: sub[1][0].toUpperCase() + sub[1].slice(1), fam: 'sub', lean: false, marks: [[sub[0], sub[0] + sub[2]]] };
      else if (b) r = { g: b.id, label: G[b.id][0], fam: G[b.id][1], lean: false, marks: b.h };
      else r = { g: 'other', label: ids.length ? 'Other' : '', fam: 'none', lean: false, marks: [] };
      if (!lean) headGeneral = !SUBSET.test(t) && !sub;
      res.push(r);
    });
    return res;
  }
  const labels = title => (secGroups(title) || ALL).concat('other').filter((v, i, a) => a.indexOf(v) === i).map(id => [id, id === 'other' ? 'Other' : G[id][0], id === 'other' ? 'none' : G[id][1]]);
  const groupInfo = id => id === 'other' ? ['Other', 'none'] : G[id] && [G[id][0], G[id][1]];
  // short, text-free fingerprint so a remembered correction is dropped if WHO edits the sentence
  const fp = s => { let h = 5381; for (const c of s.replace(/\s+/g, ' ').trim()) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };
  const known = title => SEC.some(([re]) => re.test(title.trim())); // a WHO sub-heading with its own rules, e.g. Immunophenotype inside Histopathology
  return { known, split, assign, subtypeNames, labels, groupInfo, fp, secGroups };
})();
/* ---------- PAGE: reads the WHO page, draws the grouped view beside it, proves nothing is missing ---------- */
(() => {
  if (typeof document === 'undefined') return;
  // helper apps may hand the script a wrapped window, so ask for the frame instead of comparing window objects
  try { if (window.frameElement) return; } catch (e) { return; }
  if (document.documentElement.dataset.whoRegroup) return;
  document.documentElement.dataset.whoRegroup = 'on';
  const VERSION = '0.1.4';
  // Corrections Claude has built in: {'/chaptercontent/45/38': {'Histopathology|7': ['nuc', fingerprint]}}
  const BUILTIN = {};
  const ATOMIC = 'table,img,svg,figure,video,canvas,iframe,object,button,input,select,textarea';
  const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/;
  const norm = s => s.replace(/[\s\u200b\ufeff]+/g, '');          // compare every visible character; ignore only blank space
  const clean = s => s.replace(/\s+/g, ' ').trim();
  const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('whoRegroup.' + k)) ?? d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem('whoRegroup.' + k, JSON.stringify(v)); } catch (e) { /* private window: settings last for this page only */ } } };
  const page = () => location.pathname.replace(/\/$/, '');
  const h = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

  /* ----- 1. read the page ----- */
  const INLINE = /^(A|ABBR|B|BDI|BDO|CITE|CODE|EM|FONT|I|LABEL|MARK|Q|S|SMALL|SPAN|STRONG|SUB|SUP|TIME|U|VAR|WBR|BR)$/;
  const isInline = e => INLINE.test(e.tagName) && !e.querySelector('p,div,ul,ol,li,dl,table,h1,h2,h3,h4,h5,h6,section,article');
  // WHO writes each section as <div class="description"><p>heading</p><span class="description">text</span></div>
  function findRoot() {
    const d = [...document.querySelectorAll('div.description')].filter(x => x.firstElementChild && !x.parentElement.closest('.modal'));
    if (!d.length) return null;
    let r = d[0].parentElement; while (r && !d.every(x => r.contains(x))) r = r.parentElement;
    if (!r || r === document.body) return null;
    return { root: r, hs: new Set(d.map(x => x.firstElementChild).filter(x => clean(x.textContent) && clean(x.textContent).length < 120 && x.nextElementSibling)) };
  }
  // the section list WHO shows at the left of the page: every name on it must have arrived in the text
  const navNames = () => [...document.querySelectorAll('.chapcon-nav-tabs li')].map(x => clean(x.textContent)).filter(Boolean);
  // cut the content into blocks. Every text node lands in exactly one block.
  function blocks(root, hs) {
    const out = []; let run = null;
    const flush = () => { if (run) { if (run.nodes.some(n => norm(n.textContent) || (n.querySelector && n.querySelector(ATOMIC)))) out.push(run); run = null; } };
    const visit = (el, li) => {
      for (const c of [...el.childNodes]) {
        if (c.nodeType === 3) { if (!run) run = { type: 'p', nodes: [], el, li }; run.nodes.push(c); continue; }
        if (c.nodeType !== 1 || SKIP.test(c.tagName)) continue;
        if (c.matches(ATOMIC)) { flush(); out.push({ type: 'whole', nodes: [c], el: c }); continue; }
        if (isInline(c) && !c.querySelector(ATOMIC)) { if (!run) run = { type: 'p', nodes: [], el, li }; run.nodes.push(c); continue; }
        flush();
        if (hs.has(c)) { out.push({ type: 'h', nodes: [c], el: c }); continue; }
        visit(c, c.tagName === 'LI' ? c : li); flush();
      }
    };
    visit(root, null); flush();
    for (const b of out) {
      b.text = b.nodes.map(n => n.textContent).join('');
      if (b.type !== 'p') continue;
      const t = clean(b.text); if (!t) continue;
      if (/^H[1-6]$/.test(b.el.tagName) || (t.length < 90 && !/[.;:,]$/.test(t) && !b.li && allBold(b))) b.type = 'sub';
    }
    return out;
  }
  function allBold(b) { return b.nodes.every(n => n.nodeType === 3 ? !norm(n.data) || weight(n.parentElement) >= 600 : !norm(n.textContent) || weight(deep(n)) >= 600); }
  const deep = e => { while (e.children.length === 1 && clean(e.children[0].textContent) === clean(e.textContent)) e = e.children[0]; return e; };
  const weight = e => parseInt(getComputedStyle(e).fontWeight, 10) || 400;

  /* ----- 2. copy one stretch of a block, keeping WHO's italics, links and superscripts ----- */
  let links = new WeakMap();
  function cloneStretch(nodes, from, to, cls) {
    let pos = 0; const frag = document.createDocumentFragment();
    const walk = (n, into) => {
      if (n.nodeType === 3) {
        const a = pos, b = pos + n.data.length; pos = b;
        const s = Math.max(a, from), e = Math.min(b, to); if (s >= e) return;
        let i = s; while (i < e) { const c = cls ? cls[i - from] : ''; let j = i + 1; while (j < e && (cls ? cls[j - from] : '') === c) j++; const piece = document.createTextNode(n.data.slice(i - a, j - a)); if (c) { const sp = h('span', c); sp.append(piece); into.append(sp); } else into.append(piece); i = j; }
        return;
      }
      if (n.nodeType !== 1) return;
      const len = n.textContent.length; if (len && (pos + len <= from || pos >= to)) { pos += len; return; }
      if (!len && !(pos >= from && pos < to)) return;
      const c = n.cloneNode(false); c.removeAttribute('id'); if (n.tagName === 'A' || n.onclick) links.set(c, n);
      for (const k of n.childNodes) walk(k, c);
      into.append(c);
    };
    nodes.forEach(n => walk(n, frag));
    return frag;
  }
  function cloneWhole(node) {
    const c = node.cloneNode(true); links.set(c, node);
    const a = node.querySelectorAll ? [...node.querySelectorAll('*')] : [], b = c.querySelectorAll ? [...c.querySelectorAll('*')] : [];
    a.forEach((x, i) => links.set(b[i], x)); return c;
  }

  /* ----- 3. build the model: sections > WHO sub-headings > groups > sentences ----- */
  const NEG = /\b(?:not|no|negative|absent|absence|lacks?|lacking|without|never|rarely|usually absent|neither|nor|except|unlike|loss of)\b/gi;
  const NUM = /(?:[<>≤≥~±]\s?)?\d+(?:[.,]\d+)*(?:\s?[–-]\s?\d+(?:\.\d+)?)?(?:\s?%|:\d+|\s?(?:mm²|mm|cm|years?|months?|kg|g)\b)?/g;
  const REFS = /\{[\s\d;,]+\}/g;                                  // WHO's PubMed numbers
  const blank = t => t.replace(REFS, m => ' '.repeat(m.length));  // same length, so positions still match
  function classes(t, marks) {
    const c = new Array(t.length).fill('');
    const put = (a, b, k) => { for (let i = a; i < b; i++) c[i] = c[i] ? c[i] + ' ' + k : k; };
    for (const m of t.matchAll(REFS)) put(m.index, m.index + m[0].length, 'r');
    t = blank(t); marks.forEach(([a, b]) => put(a, b, 'k'));
    for (const m of t.matchAll(NUM)) if (!/[A-Za-z\d]/.test(t[m.index - 1] || '') && !/[A-Za-z]/.test(t[m.index + m[0].length] || '')) put(m.index, m.index + m[0].length, 'n');
    for (const m of t.matchAll(NEG)) put(m.index, m.index + m[0].length, 'x');
    return c;
  }
  function model(root, hs) {
    const bl = blocks(root, hs), secs = []; let sec = null, part = null, n = 0;
    const newPart = b => { part = { head: b, title: b ? clean(b.text) : '', items: [], para: 0 }; sec.parts.push(part); };
    const newSec = b => { sec = { head: b, title: b ? clean(b.text) : '', parts: [] }; secs.push(sec); newPart(null); };
    newSec(null);
    bl.forEach((b, bi) => {
      b.order = bi;
      if (b.type === 'h') return newSec(b);
      if (b.type === 'sub') return newPart(b);
      part.para++;
      if (b.type === 'whole' || !sec.head) { part.items.push({ whole: true, b, para: part.para }); return; }
      const cuts = Engine.split(b.text);
      cuts.forEach(([a, z]) => { const text = b.text.slice(a, z); if (!norm(text) && part.items.length) { const p = part.items[part.items.length - 1]; if (p.b === b) { p.to = z; p.text = b.text.slice(p.from, z); return; } }
        part.items.push({ n: ++n, b, from: a, to: z, text, para: part.para }); });
    });
    // names of subtypes come from WHO's own Subtype(s) section on this page
    const st = secs.find(s => /^subtype/i.test(s.title));
    const names = st ? st.parts.flatMap(p => p.items.filter(i => !i.whole).map(i => i.text.trim())) : [];
    const subs = Engine.subtypeNames(names, clean((document.querySelector('h1') || {}).textContent || ''));
    const fixes = { ...(BUILTIN[page()] || {}), ...((store.get('fixes', {}))[page()] || {}) };
    let moved = 0;
    secs.forEach(s => s.parts.forEach(p => {
      const its = p.items.filter(i => !i.whole);
      const title = p.title && Engine.known(p.title) ? p.title : s.title;
      p.rule = title;
      const as = Engine.assign(title, its.map(i => ({ text: blank(i.text), para: i.para })), subs); its.forEach((it, i) => { Object.assign(it, as[i]); it.auto = it.g; });
      its.forEach((it, i) => {
        it.key = s.title + '|' + it.n; it.code = /^icd/i.test(s.title); const f = fixes[it.key];
        if (f && f[1] === Engine.fp(it.text)) { const gi = Engine.groupInfo(f[0]) || [f[0].replace(/^my:/, ''), 'sub']; it.g = f[0]; it.label = gi[0]; it.fam = gi[1]; it.lean = false; it.fixed = true; moved++; }
        else if (it.lean && i && !it.fixed) { it.g = its[i - 1].g; it.label = its[i - 1].label; it.fam = its[i - 1].fam; }
      });
    }));
    return { secs, count: n, blocks: bl, moved, root };
  }

  /* ----- 4. draw ----- */
  function line(it) {
    const row = h('div', 'ln' + (it.lean ? ' lean' : '')); row.dataset.n = it.n;
    const no = h('button', 'no', it.n); no.title = 'Show this sentence in the original page'; no.onclick = () => jump(it);
    const tx = h('div', 'tx'); const t = it.text, cl = it.code ? null : classes(t, it.marks || []);
    // long sentences break onto a new row after each semicolon; no character is touched
    const cuts = [0]; if (t.length > 130) for (let i = 0, d = 0; i < t.length; i++) { if ('([{'.includes(t[i])) d++; if (')]}'.includes(t[i])) d--; if (t[i] === ';' && d <= 0 && t.length - i > 12) cuts.push(i + 1); }
    cuts.push(t.length);
    for (let i = 0; i + 1 < cuts.length; i++) { const s = h('span', cuts.length > 2 ? 'pc' : ''); s.append(cloneStretch(it.b.nodes, it.from + cuts[i], it.from + cuts[i + 1], cl && cl.slice(cuts[i], cuts[i + 1]))); tx.append(s); }
    row.append(no, tx);
    if (it.g !== 'plain') { const mv = h('button', 'mv', '⇄'); mv.title = 'Move to another group'; mv.onclick = () => menu(it, row); row.append(mv); if (it.fixed) row.classList.add('fixed'); }
    return row;
  }
  function draw(m) {
    links = new WeakMap(); const box = h('div', 'pg');
    m.secs.forEach(s => {
      const se = h('section'); if (s.head) { const H = h('h2'); H.dataset.o = s.head.order; H.append(cloneStretch(s.head.nodes, 0, s.head.text.length)); se.append(H); }
      s.parts.forEach(p => {
        if (p.head) { const H = h('h3'); H.dataset.o = p.head.order; H.append(cloneStretch(p.head.nodes, 0, p.head.text.length)); se.append(H); }
        const g = new Map(); const wholes = [];
        p.items.forEach(it => { if (it.whole) { wholes.push(it); return; } if (!g.has(it.g)) g.set(it.g, []); g.get(it.g).push(it); });
        // "Other" always last, everything else in the order WHO first mentions it
        const keys = [...g.keys()].sort((a, b) => (a === 'other') - (b === 'other'));
        keys.forEach(k => { const its = g.get(k), L = its[0].label; const e = h('div', 'gr f-' + its[0].fam + (L ? '' : ' nol')); if (L) { const lb = h('div', 'lb'); lb.append(h('span', '', L)); e.append(lb); } const l = h('div', 'ls'); its.forEach(i => l.append(line(i))); e.append(l); se.append(e); });
        wholes.forEach(it => { const w = h('div', 'wh'); w.dataset.o = it.b.order; if (it.b.type === 'whole') w.append(cloneWhole(it.b.nodes[0])); else w.append(cloneStretch(it.b.nodes, 0, it.b.text.length)); se.append(w); });
      });
      if (se.childNodes.length) box.append(se);
    });
    return box;
  }

  /* ----- 5. proof: rebuild the page's full text from what is on screen and compare it with WHO's, character by character ----- */
  function prove(m, box) {
    const raw = []; const w = document.createTreeWalker(m.root, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) if (!n.parentElement.closest('script,style,noscript,template')) raw.push(n.data);
    const want = norm(raw.join(''));
    const byBlock = new Map(), add = (o, k, t) => { if (!byBlock.has(o)) byBlock.set(o, []); byBlock.get(o).push([k, t]); };
    box.querySelectorAll('[data-o]').forEach(e => add(+e.dataset.o, 0, e.textContent));
    const its = new Map(); m.secs.forEach(s => s.parts.forEach(p => p.items.forEach(i => { if (!i.whole) its.set(i.n, i); })));
    const seen = new Set(); let dup = 0;
    box.querySelectorAll('.ln').forEach(e => { const k = +e.dataset.n; if (seen.has(k)) dup++; seen.add(k); add(its.get(k).b.order, k, e.querySelector('.tx').textContent); });
    const got = norm([...byBlock.keys()].sort((a, b) => a - b).map(o => byBlock.get(o).sort((a, b) => a[0] - b[0]).map(x => x[1]).join('')).join(''));
    const cnt = (e, q) => e.querySelectorAll(q).length;
    const pics = ['img', 'table', 'a'].every(q => cnt(m.root, q) <= cnt(box, q));
    let at = -1; if (want !== got) { at = 0; while (want[at] === got[at]) at++; }
    return { ok: want === got && !dup && seen.size === m.count && pics, shown: seen.size, total: m.count, chars: want.length, at, why: want !== got ? 'text differs at character ' + at : dup ? 'a sentence appears twice' : !pics ? 'a picture, table or link is missing' : '' };
  }

  /* ----- 6. toolbar and behaviour ----- */
  let host, sh, bar, body, cur = null, state = null, watcher = null, orig = false;
  function mount() {
    host = h('div'); host.id = 'who-regroup'; sh = host.attachShadow({ mode: 'open' });
    const st = h('style'); st.textContent = CSS_TEXT; bar = h('div', 'bar'); body = h('div', 'bd'); sh.append(st, bar, body);
    sh.addEventListener('click', e => {   // links and thumbnails still do what they do on the WHO page
      const path = e.composedPath(); for (const x of path) { if (x === sh) break; const o = links.get(x); if (o) { if (x.tagName === 'A' && x.href && x.target === '_blank') return; e.preventDefault(); o.click(); return; } }
    });
  }
  const fab = h('button'); fab.textContent = 'Group this page'; fab.id = 'who-regroup-start';
  fab.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483000;padding:12px 18px;border:0;border-radius:24px;background:#17506b;color:#fff;font:600 16px system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.25);cursor:pointer';
  fab.onclick = () => { store.set('on', true); start(); };

  // a small sign on WHO pages that have no tumour text, so it is clear the add-on is running
  const sign = h('div', '', 'WHO regrouper is on. Open a tumour page to use it.'); sign.id = 'who-regroup-sign';
  sign.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483000;padding:9px 14px;border-radius:20px;background:#e6eff3;color:#17506b;border:1px solid #17506b;font:14px system-ui,sans-serif;pointer-events:none';
  const place = e => { if (!e.isConnected) (document.body || document.documentElement).append(e); };

  const stamp = r => norm(r.textContent).length;
  async function settle() {           // wait until WHO has stopped adding text
    let last = -1, same = 0; for (let i = 0; i < 60; i++) { const f = findRoot(); const v = f && f.root ? stamp(f.root) : -2; same = v === last && v > 0 ? same + 1 : 0; if (same >= 3) return f; last = v; await new Promise(r => setTimeout(r, 250)); } return findRoot();
  }
  let busy = false;
  async function start() {
    if (busy) return; busy = true; const at = page();
    try {
      fab.textContent = 'Reading the page…'; const f = await settle(); fab.textContent = 'Group this page';
      if (!f || !f.root || page() !== at) return;
      show(f);
    } finally { busy = false; }
  }
  function show(f) {
    const keep = host && host.isConnected ? host.scrollTop : null;
    const root = f.root, m = model(root, f.hs), box = draw(m), p = prove(m, box);
    if (!host) mount();
    state = { root, m, p, f }; cur = page(); fab.remove();
    root.before(host); body.replaceChildren(p.ok ? box : h('div', 'bad', 'The check failed (' + p.why + '), so this page is left exactly as WHO shows it. Tell Claude the page address.'));
    toolbar(m, p);  setOriginal(!p.ok); body.style.setProperty('--bar', bar.offsetHeight + 6 + 'px');
    if (keep !== null) host.scrollTop = keep; else if (p.ok) host.scrollIntoView({ block: 'start' });
    if (watcher) watcher.disconnect(); let t; const size = stamp(root);
    watcher = new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { if (page() !== cur || !root.isConnected) return; if (stamp(root) !== size) { const g = findRoot(); if (g && g.root) show(g); } }, 600); });
    watcher.observe(root, { childList: true, characterData: true, subtree: true });
  }
  function setOriginal(v) { orig = v; if (!state) return; state.root.style.display = v ? '' : 'none'; body.style.display = v && state.p.ok ? 'none' : ''; host.classList.toggle('o', v); sh.querySelectorAll('.seg button').forEach((b, i) => b.classList.toggle('on', (i === 1) === v)); }
  function stop() { store.set('on', false); setOriginal(true); if (watcher) watcher.disconnect(); host.remove(); state = null; cur = null; document.body.append(fab); }
  function toolbar(m, p) {
    bar.replaceChildren();
    const seg = h('div', 'seg'); const a = h('button', '', 'Grouped'), b = h('button', '', 'Original'); a.onclick = () => p.ok && setOriginal(false); b.onclick = () => setOriginal(true); seg.append(a, b);
    const ct = h('div', 'ct ' + (p.ok ? 'ok' : 'no'), p.ok ? '✓ ' + p.shown + ' of ' + p.total + ' sentences shown' : '✕ Check failed: showing the original'); ct.title = p.chars.toLocaleString() + ' characters compared with the WHO page';
    bar.append(seg, ct);
    const titles = m.secs.map(s => s.title.toLowerCase()), miss = navNames().filter(x => !titles.includes(x.toLowerCase()));
    if (miss.length) bar.append(h('div', 'warn', 'WHO has not loaded: ' + miss.join(', ') + '. Reload the page.'));
    const at = [...new Map([...m.root.querySelectorAll('a[href*="/attachment/"]')].map(a => [a.getAttribute('href'), a])).values()];
    if (at.length) { const w = h('div', 'box', 'On separate WHO pages: '); at.forEach((a, i) => { const l = h('a', '', clean(a.textContent)); l.href = a.href; l.target = '_blank'; l.rel = 'noopener'; const nx = a.nextSibling && a.nextSibling.nodeType === 3 ? (a.nextSibling.data.match(/^\s*((?:Box|Table|Fig\.?)\s*\d+(?:\.\d+)*)/) || [])[1] : ''; if (nx) l.textContent = clean(nx); w.append(i ? ', ' : '', l); }); bar.append(w); }
    const sp = h('div', 'sp'); bar.append(sp);
    const fx = countFixes(); if (fx) { const c = h('button', 'tb', 'Copy ' + fx + ' correction' + (fx > 1 ? 's' : '') + ' for Claude'); c.onclick = () => copyFixes(c); bar.append(c); }
    const mk = h('button', 'tb', 'Highlights'); const hl = store.get('hl', true); body.classList.toggle('nohl', !hl); mk.classList.toggle('on', hl); mk.onclick = () => { const v = body.classList.toggle('nohl'); store.set('hl', !v); mk.classList.toggle('on', !v); };
    const rf = h('button', 'tb', 'References'); const sr = store.get('rf', true); body.classList.toggle('noref', !sr); rf.classList.toggle('on', sr); rf.onclick = () => { const v = body.classList.toggle('noref'); store.set('rf', !v); rf.classList.toggle('on', !v); };
    const size = d => { const v = Math.min(26, Math.max(13, store.get('fs', 17) + d)); store.set('fs', v); body.style.fontSize = v + 'px'; }; size(0);
    const mi = h('button', 'tb', 'A−'), pl = h('button', 'tb', 'A+'); mi.setAttribute('aria-label', 'Smaller text'); pl.setAttribute('aria-label', 'Larger text'); mi.onclick = () => size(-1); pl.onclick = () => size(1);
    const x = h('button', 'tb', 'Turn off'); x.onclick = stop; bar.append(mk, rf, mi, pl, x);
  }
  function jump(it) {
    setOriginal(true); const r = document.createRange(); let pos = 0, s, e; const from = it.from + (it.text.length - it.text.trimStart().length), to = it.from + it.text.trimEnd().length;
    const walk = n => { if (n.nodeType === 3) { const a = pos; pos += n.data.length; if (!s && from < pos) s = [n, from - a]; if (!e && to <= pos) e = [n, to - a]; } else n.childNodes && n.childNodes.forEach(walk); };
    it.b.nodes.forEach(walk); if (!s || !e) return; r.setStart(...s); r.setEnd(...e);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); s[0].parentElement.scrollIntoView({ block: 'center' });
    const box = state.root.closest('.scrollRow'), y = r.getBoundingClientRect(); if (box) box.scrollTop += y.top - box.getBoundingClientRect().top - box.clientHeight / 3;
  }

  /* ----- 7. corrections: kept in this browser; what is copied for Claude holds page, number and group only, never WHO text ----- */
  function allFixes() { return store.get('fixes', {}); }
  const countFixes = () => Object.values(allFixes()).reduce((a, p) => a + Object.keys(p).length, 0);
  function setFix(it, g) { const f = allFixes(), p = f[page()] ||= {}; if (g === it.auto) delete p[it.key]; else p[it.key] = [g, Engine.fp(it.text), it.auto]; if (!Object.keys(p).length) delete f[page()]; store.set('fixes', f); show(findRoot() || state.f); }
  function menu(it, row) {
    const old = sh.querySelector('.mn'); if (old) { const same = old.parentNode === row; old.remove(); if (same) return; }
    const m = h('div', 'mn'); m.append(h('b', '', 'Move sentence ' + it.n + ' to'));
    const seen = new Set(), add = (g, l, f) => { if (seen.has(g)) return; seen.add(g); const b = h('button', 'f-' + f + (g === it.g ? ' on' : ''), l); b.onclick = () => setFix(it, g); m.append(b); };
    Object.values(state.m.secs).forEach(s => s.parts.forEach(p => { if (p.items.includes(it)) { p.items.forEach(i => !i.whole && i.g !== 'plain' && add(i.g, i.label || 'Other', i.fam)); Engine.labels(p.rule).forEach(x => add(...x)); } }));
    const inp = h('input'); inp.placeholder = 'New group name'; inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && inp.value.trim()) setFix(it, 'my:' + inp.value.trim()); }; const ok = h('button', '', 'Add'); ok.onclick = () => inp.value.trim() && setFix(it, 'my:' + inp.value.trim());
    m.append(inp, ok); row.append(m);
  }
  async function copyFixes(btn) {
    const f = allFixes(); let t = 'WHO regroup corrections (v' + VERSION + ')\n';
    for (const p in f) for (const k in f[p]) t += p + ' | ' + k.replace('|', ' | sentence ') + ' | ' + f[p][k][2] + ' → ' + f[p][k][0] + ' | ' + f[p][k][1] + '\n';
    try { await navigator.clipboard.writeText(t); btn.textContent = 'Copied. Paste it to Claude'; } catch (e) { const a = h('textarea'); a.value = t; a.className = 'ta'; bar.append(a); a.select(); }
  }

  const CSS_TEXT = `:host{all:initial;display:block;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#111;background:#fff;height:97vh;height:97dvh;overflow-y:auto;container-type:inline-size}
:host(.o){height:auto;overflow:visible}
*{box-sizing:border-box}
button{font:inherit;cursor:pointer}
button:focus-visible,input:focus-visible{outline:2px solid #17506b;outline-offset:2px}
.bar{position:sticky;top:0;z-index:50;display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;padding:6px 10px;background:#fff;border-bottom:1px solid #cfd8dc;font-size:14px}
.seg{display:flex;border:1px solid #17506b;border-radius:8px;overflow:hidden}
.seg button{border:0;background:#fff;color:#17506b;padding:7px 12px}
.seg button.on{background:#17506b;color:#fff}
.ct{font-weight:600}.ct.ok{color:#1d6b3a}.ct.no{color:#a3261d}
.warn{color:#7a4b00;max-width:44ch}
.sp{flex:1}
.tb{border:1px solid #b9c5cb;border-radius:8px;background:#fff;color:#222;padding:7px 9px}
.tb.on{background:#e6eff3;border-color:#17506b}
.ta{width:100%;height:90px}
.bd{font-size:17px;line-height:1.5;padding:4px 12px 40px}
.bad{margin:16px 0;padding:14px;border-left:4px solid #a3261d;background:#fbeeed}
h2{font-size:1.3em;line-height:1.25;margin:1em 0 .4em;padding-bottom:.15em;border-bottom:2px solid #17506b;color:#17506b}
h3{font-size:1.06em;margin:.9em 0 .35em}
h2 *,h3 *,.wh h1,.wh h2,.wh h3,.wh h4{margin:0}
.gr{--c:#8a979e;--p:#f4f6f7;display:grid;grid-template-columns:minmax(120px,11em) 1fr;margin:0 0 10px;border-left:4px solid var(--c)}
.gr.nol{grid-template-columns:1fr;border-left-color:#d5dcdf}
.lb{font-weight:650;font-size:.88em;line-height:1.3;padding:8px 10px;background:var(--p)}
.ls{min-width:0;padding:2px 0 2px 8px}
.ln{position:relative;display:grid;grid-template-columns:2.4em minmax(0,1fr) 34px;align-items:start;padding:4px 0}
.ln+.ln{border-top:1px solid #e8edef}
.ln.lean{border-top:0;padding-top:0}
.ln.lean .tx{padding-left:14px;border-left:2px solid #d5dcdf}
.no{border:0;background:none;color:#66747b;font-size:.75em;padding:.35em 4px 0 0;text-align:right;font-variant-numeric:tabular-nums}
.tx{overflow-wrap:anywhere;padding-left:4px;max-width:78ch}
.pc{display:block}.pc+.pc{padding-left:16px}
.tx a{color:#0b5f8a}
.mv{border:0;background:none;color:#8a979e;font-size:16px;padding:2px 6px;min-height:28px}
.ln.fixed .mv{color:#1d6b3a}
.k{font-weight:650}.n{font-weight:650}.x{color:#b3261e;font-weight:650}
.nohl .k,.nohl .n,.nohl .x{font-weight:inherit;color:inherit}
.f-num{--c:#c79a00;--p:#fdf7df}.f-site{--c:#2f8f83;--p:#e6f4f2}.f-clin{--c:#3d7cc0;--p:#e9f1fa}.f-gene{--c:#6a5cc2;--p:#efedfa}.f-cause{--c:#c9701d;--p:#fcf0e5}.f-look{--c:#4d8f3c;--p:#ecf5e9}.f-ihc{--c:#b0487f;--p:#f9ebf3}.f-ddx{--c:#3f51a3;--p:#eaedf8}.f-out{--c:#a5413a;--p:#f9eceb}.f-sub{--c:#1f7a99;--p:#e4f3f8}.f-name{--c:#6d7a80;--p:#f0f3f4}
.mn{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0 8px;padding:10px;border:1px solid #b9c5cb;border-radius:8px;background:#fff;font-size:14px}
.mn b{width:100%}
.mn button{border:1px solid #cfd8dc;border-left:4px solid var(--c,#8a979e);background:#fff;color:#111;border-radius:6px;padding:7px 10px}
.mn button.on{background:var(--p,#eee);font-weight:650}
.mn input{font:inherit;font-size:16px;padding:6px 8px;border:1px solid #b9c5cb;border-radius:6px}
.wh{margin:12px 0;overflow-x:auto}.wh img{max-width:100%;height:auto;cursor:pointer}
.wh table{border-collapse:collapse}.wh td,.wh th{border:1px solid #cfd8dc;padding:6px 8px;text-align:left;vertical-align:top}
@container (max-width:640px){.gr{display:block}.lb{padding:5px 10px}.ln{grid-template-columns:1.9em minmax(0,1fr) 32px}}
.box{color:#333}.box a{color:#0b5f8a}
.r,.r *{color:#7b878d;font-size:.86em}.r a,a .r{color:#7b878d!important}
.noref .r{display:none}
h2{scroll-margin-top:var(--bar,60px)}
.lb span{display:block;position:sticky;top:calc(var(--bar,60px) + 4px)}
`;

  document.addEventListener('click', e => {
    const li = e.target.closest && e.target.closest('.chapcon-nav-tabs li'); if (!li || !state || orig) return;
    const name = clean(li.textContent).toLowerCase(), H = [...sh.querySelectorAll('h2')].find(x => clean(x.textContent).toLowerCase() === name);
    if (H) setTimeout(() => H.scrollIntoView({ block: 'start' }), 60);
  }, true);

  // WHO changes page without reloading, so keep an eye on the address
  let lastPath = null;
  function tick() {
    if (page() !== lastPath) { lastPath = page(); if (state) { state.root.style.display = ''; if (watcher) watcher.disconnect(); host.remove(); state = null; cur = null; } fab.remove(); }
    if (state && !state.root.isConnected) { host.remove(); state = null; }
    if (!state && !busy) { const f = findRoot(); if (f && f.root) { sign.remove(); if (store.get('on', false)) start(); else place(fab); } else { fab.remove(); if (!document.querySelector('.modal.show')) place(sign); } }
  }
  setInterval(tick, 700); tick();
})();
})();
