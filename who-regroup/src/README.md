# WHO page regrouper

A userscript for Firefox, Chrome, Edge and Safari (iPad). On an open page of the WHO Classification of Tumours online it rearranges the sentences on screen into small labelled groups, word for word, for a signed-in subscriber.

- It contains no WHO text, stores none and sends nothing anywhere.
- Before showing the grouped view it compares every character with the original page. If anything differs, it shows the original instead.
- Coding, terminology, diagnostic criteria and staging keep their original order.

Files: `engine.js` (sentence splitting and grouping rules), `ui.js` (page reading, drawing, check), `style.css`, `fixes.json` (built-in corrections: page, sentence number, group). `python3 build.py` writes `dist/`. Raise `VERSION` for every release so browsers update.
