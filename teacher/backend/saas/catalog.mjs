// Shared pure calculation for a fresh 30-day order. The server always recalculates.
export const tariff=2
export const soloCents=990
export const passBeans=plan=>['month','year'].includes(plan)?20:0
export const baseCents=1990, extraCents=1000
export const yuan=cents=>(cents/100).toFixed(2)
export function price(sku,quantity){
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>9999)return null
  if(sku==='solo')return quantity===1?soloCents:null
  if(sku==='family')return baseCents+(quantity-1)*extraCents
  if(sku==='extra')return quantity*extraCents
  if(sku==='school'||sku==='sample')return quantity===2?0:null
  return null
}

// Public policy bundle shown at the time of account creation.
export const previousLegalVersion='2026-12-29.4'
export const legalVersion='2026-12-30.1'
// The local key update leaves existing tutoring and photo permissions unchanged.
export const deviceConsentEditions=[legalVersion,'2026-12-29.8','2026-12-29.7','2026-12-29.6']
// Existing records remain readable. Device storage requires a local opt-in for online tutoring.
export const acceptedEditions=[...deviceConsentEditions,'2026-12-29.5',previousLegalVersion,'2026-12-29.3','2026-12-29.2']
export const acceptedEdition=v=>acceptedEditions.includes(v)
