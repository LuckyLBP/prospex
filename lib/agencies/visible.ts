// En byrålista som Spaning sökt fram är privat för de bolag som bett om den (list_requests) tills en admin publicerar den.

/** SQL-villkor för om bolaget i `orgParam` ($n) får se källan med aliaset `s`. */
export const visibleTo = (orgParam: string) =>
  `(s.published or (s.method = 'agency' and exists (select 1 from list_requests lr where lr.supplier_id = s.id and lr.org_id = ${orgParam})))`;
