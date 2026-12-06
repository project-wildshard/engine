# A copy without a receipt cooks its raw

- Cook-ahead was red from 12-06 02:53 UTC, and v0.1.123's train held
  at its cook prefill: after the cook, open-plot-desert-ruin (0.0.2)
  and open-plot-thin-ice (0.0.3), two live heads no pin names, had no
  index with a verdict. At a new cook hash nothing is held, so the
  worker cooked both from the API's migrated copies, and a copy has no
  validation.json (the chain drops the author's receipt): no admission
  row, and a page would leave both zones out.
- Both live raws validate as they are and carry a good receipt (read
  from the API's live heads). Under CM5 a raw cook whose chain made the
  listed copy is that copy's cook, so the worker now cooks the raw when
  a copy cook comes back without a receipt and the raw has one. The
  cook hash is unchanged (worker code only).
- `cook-copy-receipt.test.ts` lists a receipt-less copy for a raw that
  carries a receipt and asserts the worker cooks the raw, which holds.
- The second prefill (ce052be) cooked both raws, but each key already
  held the verdict-less copy cook from the first run, and a key takes
  only the output it holds ("Cook output differs"). An index that no
  validator admitted holds nothing a page will take, so a cook of the
  same upload that carries a verdict now replaces it (purged as FER16
  purges a re-judged index). An admitted index never gives way.
  `cook-prefill.test.ts` holds both rules.
