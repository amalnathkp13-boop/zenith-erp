# GSTIN company autofill

Enter a GSTIN while adding a company customer or supplier and retrieve its legal name, trade name, registered address and registration status. Offer editable suggestions without changing the existing contact save path, personal contacts, shared navigation or issued bills.

## Approaches

The reviewed `gst-validator` and `GST-Verification-API` repositories rely on CAPTCHA and undocumented portal endpoints. The `gstinapi/gst-verification-api` repository supplies MIT-licensed Java integration examples for an authenticated commercial API. Use that integration for the automatic lookup requested by the user, disabled until an administrator configures their own account. No account registration, credit purchase or real paid lookup is part of implementation.

## Design

- A Contacts service validates through the existing India GSTIN validator and resolves authorized active-organization membership and Contacts write permission before reading configuration or cached data.
- A server-only API key and explicit organization binding enable one organization's provider account per deployment. No key, credit balance or raw upstream error is sent to the browser.
- Successful results are cached for 24 hours, bounded to 500 records. Limit cache misses to 20 per minute. Use bounded HTTP requests, no redirects and no automatic retries.
- New-company forms on Contacts Dashboard, All Contacts, Customers and Suppliers share a client enhancement. Typing a complete GSTIN starts lookup after a short pause. A lookup button also supports explicit retry. Empty names and PAN fields may be filled. Existing user values require an explicit Apply action and are never overwritten by a late response.
- Show legal name, trade name, registered address, status, source and lookup time. Address is a suggestion, not a silent write into an unrelated postal record. Keep all contact changes behind the existing Save action.
- The existing Integrations lookup screen uses the same service and removes the misleading format-only verification history from this screen. Historical database rows remain untouched.
- Unconfigured, invalid, inactive, unavailable, timeout, bad JSON, mismatched identity and expired-cache cases leave manual entry available. Inactive registrations are displayed but not automatically applied.

## Verification

Test the actual Groovy script against a loopback mock provider, the client script in a browser, and both Moqui renderers in disposable staging. Check permissions, organization isolation, response races, manual edits, cache expiry, bounded responses and provider errors. Never run writes on a real tenant.
