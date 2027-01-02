// The caller supplies an organization ID resolved from its authorized scope or tenant record.
// Recording money is on for every shop. A saved 'N' switches one shop off; a saved 'Y' keeps it on after a review.
// A shop with its own general ledger stays off until then: its openings, expenses and transfers are kept in the
// cashbook only, so its ledger and its cashbook would show different money.
def organizationId = cashbookOrganizationPartyId?.toString()
if (!organizationId || organizationId == '_NA_') return [mode:'N', enabled:false, reason:'Select your business first.']

def saved = ec.entity.find('zenith.erp.base.CompanySettings').condition([organizationPartyId:organizationId, settingKey:'OWNER_CASHBOOK_ENABLED'])
    .useCache(false).disableAuthz().one()?.settingValue
if (saved && saved != 'Y') return [mode:'N', enabled:false, reason:'Money entry is switched off for this business. Ask support to switch it on.']
if (saved != 'Y' && ec.service.sync().name('mantle.ledger.LedgerServices.find#PartyAcctgPreference')
        .parameter('organizationPartyId', organizationId).disableAuthz().call()?.partyAcctgPreference)
    return [mode:'LEDGER', enabled:false, reason:'This business also keeps full ledger accounts. Ask support to check them before you enter money here.']
return [mode:'Y', enabled:true, reason:'']
