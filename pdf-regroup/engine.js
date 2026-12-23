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
    // ---- wider medical groups (AMBOSS and textbooks)
    immf:   ['Immunofluorescence', 'ihc', /\b(immunofluorescen\w+|IF (?:microscopy|staining|shows)|linear (?:staining|deposit\w*|IgG)|granular (?:staining|deposit\w*|pattern)|full[- ]house|Ig[AGM](?:\d)?|C3|C1q|C4d?|kappa|lambda|immune (?:complex(?:es)?|deposits?)|electron-dense|subepithelial|subendothelial|mesangial deposits?|pauci-immune)\b/g],
    glom:   ['Glomeruli', 'look', /\b(glomerul\w+|mesangi\w+|crescent\w*|podocyt\w*|foot process(?:es)?|Bowman\w*|capillary (?:walls?|loops?|tufts?)|GBM|basement membranes?|endocapillary|double contours?|tram[- ]track\w*|nodular glomerulosclerosis|hyalinosis|Kimmelstiel\w*)\b/gi],
    tubint: ['Tubules and interstitium', 'look', /\b(tubul(?:ar|es?|itis|ointerstitial)|interstiti\w+|tubular atrophy|brush border|(?:hyaline|red (?:blood )?cell|RBC|WBC|granular|muddy brown|waxy|fatty) casts?|peritubular|collecting ducts?|loop of Henle|IFTA)\b/gi],
    vess:   ['Vessels', 'look', /\b(arteri(?:es|al|oles?|olar|tis|osclerosis|olosclerosis)|vasculitis|fibrinoid|intimal|intima|thromb\w+|onion[- ]skin\w*|endotheli\w+|veins?|venous|venules?|embol\w+|aneurysm\w*)\b/gi],
    immun:  ['Immune mechanism and antibodies', 'gene', /\b(autoantibod\w+|autoimmun\w+|antibod(?:y|ies)|ANCA|ANA|anti-\w+|complement|hypersensitivity|T[- ]cells?|B[- ]cells?|cytokines?|interleukins?|IL-\d+|TNF\S*|HLA\S*|immune[- ]mediated|molecular mimicry|antigens?|MHC)\b/g],
    mech:   ['Mechanism', 'gene', /(→|\b(?:leads? to|leading to|results? (?:in|from)|resulting in|due to|because|mechanism\w*|pathophysiolog\w+|pathogenes[ei]s|triggers?|triggered|mediated|deficien\w+|impaired|dysfunction\w*|secret\w+|releas\w+|accumulat\w+|degrad\w+|synthesi\w+|activat\w+)\b)/gi],
    drug:   ['Medicines', 'out', /\b(\d+(?:\.\d+)? ?(?:mg|mcg|µg|g|units?|IU)(?:\/\w+)?|IV|IM|PO|orally|oral(?:ly)?|intravenous\w*|topical\w*|dos(?:e|es|age|ing)|antibiotics?|corticosteroids?|glucocorticoids?|steroids?|\w+(?:mab|nib|cillin|cycline|mycin|floxacin|azole|vir|statin|prazole|olol|pril|sartan|parin|semide|thiazide|sone|solone|triptan|setron|gliptin|gliflozin)s?|anticoagula\w+|antihypertensives?|analges\w+|NSAIDs?|diuretics?|vaccin\w+|immunosuppressants?|cyclophosphamide|methotrexate|azathioprine|insulin therapy|first-line|second-line|drug of choice)\b/g],
    proc:   ['Surgery and procedures', 'out', /\b(surg(?:ery|ical|eries)|\w+ectomy|\w+ostomy|\w+plasty|resection|excision|drainage|debridement|transplant\w*|dialysis|plasma exchange|plasmapheresis|phototherapy|ablation|emboli[sz]ation|ligation|stent\w*|cryotherapy|laser|radiotherapy|radiation therapy|endoscopic (?:treatment|resection|therapy|ligation))\b/gi],
    care:   ['General care and follow-up', 'out', /\b(supportive|monitor\w*|follow[- ]up|consult\w*|refer(?:ral|red)?|admi(?:t|ssion)|hospitali\w+|ICU|lifestyle|counsel\w*|education|avoid\w*|avoidance|screen(?:ing|ed)?|surveillance|rest|hydration|fluids?|nutrition\w*|conservative|observation|reassess\w*)\b/gi],
    caut:   ['Contraindications and cautions', 'ddx', /\b(contraindicat\w+|caution|do not|should not|must not|adverse (?:effects?|events?|reactions?)|side effects?|toxicit\w+|pregnan(?:t|cy)|interact(?:s|ions?)|warning|red flags?)\b/gi],
    indic:  ['When to do it', 'clin', /\b(indicat(?:ed|ions?)|recommended (?:for|in|if)|consider(?:ed)? (?:for|in|if)|suspected|candidates?|criteria|threshold|all patients|in patients (?:with|who)|required (?:for|if|in))\b/gi],
    biopsy: ['Biopsy', 'look', /\b(biops(?:y|ies|ied)|histolog\w+|histopatholog\w+|fine-needle|punch|shave|core needle|specimens?)\b/gi],
    comp:   ['Complications', 'out', /\b(complicat\w+|sequelae?|sepsis|shock|organ failure|(?:renal|kidney|liver|hepatic|heart|cardiac|respiratory) failure|perforat\w+|strictures?|death|chronic (?:kidney|liver) disease|ESRD|end-stage)\b/gi],
    course: ['Course over time', 'out', /\b(self-limit\w+|resolv\w+|resolution|onset|acute(?:ly)?|chronic(?:ally)?|gradual\w*|sudden\w*|within \d+|days?|weeks?|lasts?|duration|phases?|stages? of|progress\w*|remission|latent|latency|incubation)\b/gi],
    exam:   ['Examination findings', 'clin', /\b(on (?:physical )?examination|auscultat\w+|palpat\w+|percuss\w+|tenderness|murmurs?|rash\w*|erythema\w*|macul\w+|papul\w+|vesicles?|bullae?|pustul\w+|plaques?|petechiae|purpura|splenomegaly|hepatomegaly|ha?epatosplenomegaly|o?edema|hypertension|tachycardia|hypotension|crackles|clubbing|reflex(?:es)?|sign)\b/gi],
    urine:  ['Urine findings', 'clin', /\b(urin(?:e|ary|alysis)|proteinuria|albuminuria|ha?ematuria|casts?|nephrotic(?:-range)?|nephritic|oliguria|polyuria|dysuria|GFR|creatinine|UPCR|dysmorphic)\b/gi],
    culture:['Organisms and spread', 'cause', /\b(pathogens?|organisms?|gram[- ](?:positive|negative)|transmi(?:ssion|tted)|reservoirs?|vectors?|parasit\w+|fung(?:i|us|al)|[Ss]taphylococc\w+|[Ss]treptococc\w+|E\. coli|[Mm]ycobacteri\w+|tubercul\w+|spores?|hosts?|cultures?|contagious|droplets?)\b/g],
    types:  ['Types', 'name', /\b(types? [IVX\d]+\w*|types|forms?|class(?:es)? [IVX]+|primary|secondary|idiopathic|classified|divided into|categor\w+)\b/g],
    defn:   ['Definition and naming', 'name', /\b(defined (?:as|by)|definition|termed|terminology|synonym\w*|previously (?:called|known|classified|termed)|formerly|classif\w+|categor\w+|entity|designat\w+|not recommended|acceptable|subtypes?|variants?)\b/gi],
  };
  // groups allowed in each WHO section (order = tie-break)
  const SEC = [
    [/^(definitions?|classification|staging|scor(?:e|ing)|grading systems?|diagnostic criteria|.*\bcriteria\b|.*\bscore\b|approach|.*\balgorithm\b|steps?|procedures?|checklist|references?|further reading|bibliography|related one-minute|one-minute telegram|contents|index|abbreviations|cme information|interested in|media gallery|tips and links|objectives|key points|high-yield|authors?|acknowledg)/i, null],
    [/^(summary|overview|abstract|introduction|background|general)/i, ['freq','age','sex','geo','cause','synd','infect','mech','immun','types','symp','exam','urine','lab','imaging','biopsy','glom','immf','em','ihc','ddx','drug','proc','care','treat','comp','surv','site','defn']],
    [/^(a?etiolog|causes?|risk factors?|predispos)/i, ['infect','culture','synd','drug','cause','immun','fusion','mut','chrom','types','mech','age','sex']],
    [/^(patho-?physiolog|pathogenes|mechanism|a?etiology and patho|genetics|molecular (?:genetics|pathology|pathogen))/i, ['fusion','chrom','mut','synd','immun','infect','culture','path','origin','glom','vess','cause','mech','exam','lab']],
    [/^(clinical|signs|symptoms|manifestations|history|presentation|features|physical exam)/i, ['urine','exam','imaging','lab','symp','site','course','age','sex','freq','synd','comp','mech','treat','surv']],
    [/^(complications?|sequelae)/i, ['comp','infect','vess','mets','surv','mech','treat','freq']],
    [/^(diagnos|work-?up|investigat|evaluation|laborator|blood|confirmat|initial eval)/i, ['imaging','urine','lab','immun','culture','biopsy','em','immf','ihc','mut','ddx','indic','exam','caut','test']],
    [/^(imaging|radiolog|x-ray|ct\b|mri|ultraso|endoscop)/i, ['indic','imaging','site','size','symp','caut']],
    [/^(light micro|patholog|histolog|microscop|morpholog|glomerul|tubul|renal pathology|biopsy|light)/i, ['em','immf','ihc','spec','ddx','glom','tubint','vess','mit','nuc','strom','arch','cell','size','freq']],
    [/^(gross|macroscop)/i, ['size','cut','shape','site','vess']],
    [/^immunofluor/i, ['immf','glom','tubint','vess','ddx','freq']],
    [/^(electron|ultrastruct)/i, ['immf','glom','em','tubint','vess','ddx','freq']],
    [/^(treat|manage|therap|pharmaco|medical|surg|acute management|prevent|prophyla|supportive|conservative)/i, ['caut','drug','proc','care','indic','treat','comp','recur','surv','lab','course']],
    [/^(clinical course|prognosis|outcome|natural history|mortality)/i, ['surv','treat','recur','mets','factor','comp','course','stage','grade','age','ihc','mut']],
    [/^(special (?:patient )?groups|pregnan|children|elderly)/i, ['drug','proc','care','symp','freq','caut','mech','treat','indic']],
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
  const ALL = ['glom','immf','tubint','urine','immun','drug','proc','caut','comp','culture','biopsy','exam','vess','fusion','chrom','mut','path','ihc','spec','em','imaging','infect','synd','cause','origin','sex','geo','freq','age','site','symp','size','mit','nuc','strom','arch','cell','grade','stage','treat','recur','mets','factor','surv','ddx','test','smear','indic','care','course','mech','types','defn'];
  // small nudges: general words weigh less than specific ones
  const W = { immf:1.3, glom:1.05, tubint:1.05, vess:.8, immun:1.05, mech:.55, drug:1.1, proc:1.1, care:.7, caut:1.15, indic:.6, biopsy:.85, comp:.9, course:.55, exam:.9, urine:1.05, culture:1, types:.5, site:.8, arch:.8, cell:.9, cut:.9, surv:.9, freq:.9, defn:.6, ddx:1.3, test:.8, symp:.9, fusion:1.5, imaging:1.2, em:1.6, spec:1.2, mit:1.3, nuc:1.1, recur:1.2, mets:1.05, factor:1.05, treat:1, path:.9, age:.95, sex:1.35, synd:1.2, infect:1.2, size:1.3, stage:.9, grade:.9, geo:1.1 };

  // a sentence that leans on the one before it
  const LEAN = /^\s*[("“]*(?:(?:See|These|This|Those|That|Such|It|Its|They|Their|Both(?! (?:sexes|genders|males|men))|Others?|Another|He|She|Here|There(?:after|fore)|The (?:latter|former|same|remaining|remainder|other|others|rest|second|third|two|three|above)|(?:Some|Many|Most|Few|None|All|Each|Either|Neither|Half|One|Two|Several|Any) of (?:these|them|those|which)|(?:In|Of|Among|For|With|Within|From|By|At|Despite|Unlike|Because of|Due to|As a result of|In addition to|Apart from|Besides) (?:these|this|such|those|them|that|both|the latter|the former|either)|However|Nevertheless|Nonetheless|Conversely|Similarly|Likewise|By contrast|In contrast|On the other hand|Alternatively|Instead|Otherwise|Thus|Hence|Consequently|Accordingly|As a result|Rather|Indeed|Specifically|In particular|For (?:example|instance)|In such|In this|If so|When (?:present|this|these|they|it)|Yet|But|And|Or|Even so|Elsewhere|Less (?:commonly|frequently|often)|More (?:rarely|commonly|frequently|often)|Occasionally|Sometimes|Rarely|Rare cases|Subsequently|Then|Also|Moreover|Furthermore|Additionally|In addition|Finally|Second(?:ly)?|Third(?:ly)?|First(?:ly)?|Still|Interestingly|Of note|Notably|Although (?:this|these|it|they)|Because (?:of )?(?:this|these|it|they)|If (?:it|they|this|these)))\b/;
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
if (typeof module !== 'undefined') module.exports = Engine;
