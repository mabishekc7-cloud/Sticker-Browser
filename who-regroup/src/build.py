"""Joins engine.js, ui.js, style.css and fixes.json into one script for every browser."""
import json,pathlib,sys
d=pathlib.Path(__file__).parent; v=(d/'VERSION').read_text().strip()
URL=(d/'UPDATE_URL').read_text().strip() if (d/'UPDATE_URL').exists() else ''
head=f"""// ==UserScript==
// @name         WHO page regrouper
// @namespace    who-regroup
// @version      {v}
// @description  Rearranges the open WHO tumour page into small labelled groups, word for word. Nothing is saved or sent.
// @match        https://tumourclassification.iarc.who.int/*
// @run-at       document-idle
// @inject-into  content
// @grant        none
// @noframes
"""
if URL: head+=f"// @updateURL    {URL}who-regroup.meta.js\n// @downloadURL  {URL}who-regroup.user.js\n"
head+="// ==/UserScript==\n"
fixes=json.dumps(json.loads((d/'fixes.json').read_text()),ensure_ascii=False)
ui=(d/'ui.js').read_text().replace('__VERSION__',v).replace('__FIXES__',fixes).replace('__CSS__',(d/'style.css').read_text().replace('\\','\\\\').replace('`','\\`'))
eng=(d/'engine.js').read_text().split("if (typeof module")[0]
(d/'dist').mkdir(exist_ok=True)
(d/'dist/who-regroup.user.js').write_text(head+"(() => {\n'use strict';\n"+eng+ui+"})();\n")
(d/'dist/who-regroup.meta.js').write_text(head)
print(v,len(eng+ui))
