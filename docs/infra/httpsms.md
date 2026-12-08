# Android SMS through httpSMS

The ERP calls the [httpSMS API](https://docs.httpsms.com/) from the server. The [upstream repository](https://github.com/NdoleStudio/httpsms) supplies the Android app and an optional self-hosted gateway. The ERP does not require a gateway process when using the hosted service.

## Enable for a company

1. Install the upstream Android app on a dedicated phone. Pair it to the httpSMS account, grant SMS permissions and check that the intended SIM is online in the gateway dashboard.
2. Supply these variables to the Moqui process through the deployment's secret configuration. Use the account API key for the ERP and keep the phone key on the Android device.

   | Variable | Value |
   | --- | --- |
   | `ZENITH_HTTPSMS_ORG` | The one ERP organization ID authorized to use this gateway |
   | `ZENITH_HTTPSMS_PHONE` | The phone's paired number, beginning with `+` and its country code |
   | `ZENITH_HTTPSMS_API_KEY` | The httpSMS account API key |
   | `ZENITH_HTTPSMS_URL` | Optional HTTPS origin of a separately operated gateway. The default is `https://api.httpsms.com`. |

3. Reload the Moqui process with the new environment. Open **Marketing → SMS Gateways** as an administrator of the configured company. Send a text to an authorized test number and check the phone and status. Use **Refresh recent conversations** to load the most recent 20 conversations and open a contact to see its most recent 20 messages.

Select a SIM whose plan permits the intended customer messaging. Use the Android gateway's regular SMS mode. An enabled app-side end-to-end encryption workflow requires separate key handling, which this integration does not implement. Message bodies pass through the configured gateway. The ERP retrieves inbox messages on demand without copying them to an ERP inbox table or exposing a webhook.

## Send a bill summary

Choose **SMS receipt** after Payment Complete, from the terminal History list, or on a saved transaction. Confirm the saved number, or enter an international number if the bill has none. The message contains the saved bill number and payable total. A credit bill also shows any balance due. **Queued** means httpSMS accepted it for the phone to send. Check the conversation for delivery status before retrying an uncertain send.

SMS is manual and independent of payment, print and WhatsApp. For receipts requiring a PDF, use the PDF or existing WhatsApp action. Remove the gateway settings and reload Moqui to turn off Android SMS.
