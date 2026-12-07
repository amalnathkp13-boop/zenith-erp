# Free GSTIN lookup with a human-entered CAPTCHA

## Staff workflow

In Contacts Dashboard, All Contacts, Customers or Suppliers, choose **Add Company** and enter a complete GSTIN. The ERP retrieves the public GST portal CAPTCHA. Type the image characters and choose **Fill company details**. No paid API account or key is needed.

Successful active registrations populate an empty company name and PAN, and show legal name, trade name, registered address, status, source and lookup time. **Use legal name** or **Use trade name** explicitly replaces an existing name. Existing user-entered PAN values remain. Addresses are shown for review, without silently creating postal records. Names longer than 120 characters are displayed without truncating them into the contact field.

The normal **Save** action still creates the company. CAPTCHA is optional for manual entry and never blocks the normal save button. Enter inside the CAPTCHA box submits lookup only. Changing the GSTIN cancels old requests and clears only untouched generated values. Inactive records are displayed without automatic application.

For a wrong or expired answer, use **Get free GST CAPTCHA** to load a new image. A challenge expires after two minutes and is single-use. The image is solved by the staff member; no OCR, paid solver, CAPTCHA bypass or scraping enumeration is included.

Integrations > GSTIN Lookup provides the same two-step workflow. The last result is held for two minutes, scoped to the signed-in user and active organization, so both Moqui render phases can show it. The old format-only global verification history is no longer displayed as live verification. Historical database rows remain untouched.

## Deployment and limits

No additional runtime package, Python service, API key, payment or database migration is required. The existing India component and its state/checksum validator must be present. Lookup is enabled by default for signed-in users with Contacts write access and valid active-organization membership. Set the server environment variable `ZENITH_GSTIN_LOOKUP_ENABLED=false` to disable it while retaining manual entry.

Outbound HTTPS access to `services.gst.gov.in` and a valid trusted certificate chain are required. Preserve normal TLS verification. The public portal's undocumented endpoints can change, reject a server, rate-limit or become unavailable. In those cases the ERP offers manual entry; maintainers should verify portal connectivity on the deployed host. This is a free portal integration, not a guaranteed government API service.

Portal cookies remain server-side in a separate cookie jar per CAPTCHA. Challenges bind to user, active organization and GSTIN. Keep deployment routing sticky to the same JVM during the two-minute challenge. The cache is process-local and cleared on restart. Successful lookups are cached by organization for 24 hours (maximum 500 entries), with visible source/time and cached status. A cached lookup may avoid another CAPTCHA within that period.

Each organization is limited to 20 start/verify operations per minute per JVM. At most five pending challenges per user and 100 per organization are retained. Connection/read timeouts are 2.5/4 seconds, bodies are limited to 64 KiB, redirects are rejected, and there are no automatic retries. Raw portal errors, cookies and answers are not exposed in logs or responses. The production host is fixed; a JVM-gated disposable test override accepts only explicit loopback ports.

Lookup never changes issued bills, payments, tax rates, inventory or the existing contact save service.

## Source and license

Native Groovy adaptation of the cookie-session, CAPTCHA and taxpayer-details sequence in [shubham-dube/GST-Verification-API](https://github.com/shubham-dube/GST-Verification-API), commit `27f4ec443757eb4817c7b8f04569217a5491dcc1`. The upstream [MIT notice](licenses/gst-verification-api-MIT.txt) is preserved. The source is used in the ERP's existing runtime, without installing its separate Flask server.

[Official GST taxpayer search instructions](https://tutorial.gst.gov.in/userguide/taxpayersdashboard/Search_Taxpayer_manual.htm) describe entering GSTIN and CAPTCHA to view taxpayer details.

## Verification

```sh
java -Dgstin.qa.disposable=true -cp 'WEB-INF/lib/*:execlib/*' \
  groovy.ui.GroovyMain docs/qa/gstin-autofill/check-lookup.groovy
java -cp 'WEB-INF/lib/*:execlib/*' \
  groovy.ui.GroovyMain docs/qa/gstin-autofill/check-result-render.groovy
node docs/qa/gstin-autofill/check-client.mjs
GSTIN_QA_DISPOSABLE=1 node docs/qa/gstin-autofill/check-runtime.mjs
```

The service tests use a loopback mock, a public documentation example identifier and synthetic company values. Browser tests simulate staff-entered CAPTCHA answers against that mock only. They do not solve a real image or make taxpayer queries. Real renderer tests verify scoped endpoints, CSRF, human CAPTCHA controls, editable autofill and Quasar form models without contact writes. Real portal verification must be completed by a staff member entering a fresh CAPTCHA.
