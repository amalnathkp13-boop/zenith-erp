# GSTIN company autofill

Enter a GSTIN while adding a company customer or supplier and retrieve its legal name, trade name, registered address and registration status. Offer editable suggestions without changing the existing contact save path, personal contacts, shared navigation or issued bills.

## Approaches

The user selected the free human-entered CAPTCHA option, superseding the initially recommended commercial API. Adapt the MIT-licensed `shubham-dube/GST-Verification-API` session/CAPTCHA sequence natively into Moqui. Do not require or enable paid API accounts, keys, CAPTCHA solvers or a separate Flask service.

## Design

- A Contacts service validates through the existing India GSTIN validator and resolves authorized active-organization membership and Contacts write permission before reading challenge or cached data.
- Each two-minute, single-use challenge has a separate server-side portal cookie jar, bound to the user, active organization and GSTIN. Show the image and accept the staff-entered answer. Never expose cookies or raw portal errors.
- Successful results are cached for 24 hours, bounded to 500 records. Limit cache misses to 20 per minute. Use bounded HTTP requests, no redirects and no automatic retries. Limit pending challenges to five per user and 100 per organization.
- New-company forms on Contacts Dashboard, All Contacts, Customers and Suppliers share a client enhancement. Typing a complete GSTIN loads a human CAPTCHA after a short pause. The staff member submits the image answer to fetch company details. A button also supports a fresh image. Empty names and PAN fields may be filled. Existing user values require an explicit Apply action and are never overwritten by a late response.
- Show legal name, trade name, registered address, status, source and lookup time. Address is a suggestion, not a silent write into an unrelated postal record. Keep all contact changes behind the existing Save action.
- The existing Integrations lookup screen uses the same service and removes the misleading format-only verification history from this screen. Historical database rows remain untouched.
- Disabled, invalid, inactive, unavailable, wrong/expired CAPTCHA, timeout, bad JSON, mismatched identity and expired-cache cases leave manual entry available. Inactive registrations are displayed but not automatically applied.

## Verification

Test the actual Groovy script against a loopback mock provider, the client script in a browser, and both Moqui renderers in disposable staging. Check permissions, organization isolation, response races, manual edits, cache expiry, bounded responses and provider errors. Never run writes on a real tenant.
