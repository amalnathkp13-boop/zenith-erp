# Zenith voice billing

The microphone next to product search opens a review for up to 12 bill lines. Say each product, quantity and unit, and pause or say **next** between items. Edit the transcript and select **Update items**, or correct the individual rows. Zenith uses the catalog selling unit and price. It converts compatible units, such as 500 g to 0.5 kg, and blocks incompatible units and fractional pieces. Every remaining row needs a product and valid quantity before the cashier can add the batch to POS or KOT.

[CARE Scribe](https://github.com/ohcnetwork/care_scribe) informed the recording and review workflow. The worker uses the MIT-licensed [ARTPARK–IISc SraVaani 1.5](https://huggingface.co/ARTPARK-IISc/SraVaani-1.5) weights through sherpa-onnx. Recognition covers Tamil, Tamil-English, Telugu, Malayalam, Kannada, Hindi and English. Review supports common spoken quantities and units in those languages. Voice search compares item codes, product names and print names, including common regional spelling variations and Latin transliterations. Mixed-language phrases such as **T rendu** can match the catalog item **Tea** with quantity **2**. The cart uses the saved Inventory name. A clear match is selected in the review. Ambiguous matches remain available for the cashier to choose. If no quantity was spoken, its field stays blank and gets focus.

## Run locally

1. Download the [SraVaani 1.5 INT8 sherpa-onnx export](https://huggingface.co/SumanthBolle/SraVaani-1.5-sherpa-onnx-int8/tree/871128932345eabad1e0510a98e61f3cc154f896) outside the Git checkout. Verify the four files against the [published SHA-256 checksums](https://huggingface.co/blackorbs/sravaani-1.5-sherpa-onnx#sravaani-15-for-sherpa-onnx-int8). This is a community conversion of the publisher's weights to dynamic INT8, with no further training. The publisher's own ONNX archive uses a different format.
2. Build the local worker from the repository root.

   ```sh
   docker build -t zenith-voice-worker docs/infra/voice-billing
   ```

3. Start the worker in the same network namespace as Zenith with the model directory mounted read-only.

   ```sh
   docker run -d --name zenith-voice-asr \
     --network container:zenith \
     --mount type=bind,src=/absolute/path/to/model,dst=/model,readonly \
     zenith-voice-worker
   ```

Voice billing is on for every tenant on every plan. The microphone always appears in POS, KOT and Direct Purchase, so start the worker as part of the same deployment. Without it a recording answers "Voice search is unavailable", and cashiers type or scan as usual. All tenants share one worker. It transcribes one recording at a time, keeps up to 11 more waiting for up to 10 seconds, and refuses the rest at once.

To switch one tenant off, a platform administrator opens **SaaS Admin → Tenants → Tenant Detail → Voice billing** and selects **Disabled**. The same card says whether the worker is running. `ZENITH_VOICE_BILLING_ORG` is no longer used.

For a native local worker, install `requirements.txt` in a Python 3.12 environment and run `python serve.py --model-dir /absolute/path/to/model`. The worker listens on loopback. The default port is 18081. Set the same alternate port with `--port` on the worker and `ZENITH_VOICE_BILLING_PORT` on Zenith. The browser requires HTTPS or localhost for microphone access.

Recordings are limited to 20 seconds and passed to the local worker in memory. Cashiers can type into the same review or use ordinary billing search if the recording is unclear.

## Run on the live server

Only a maintainer with server access does this. The microphone button appears after the application deploy, but recording works only when all three steps are done.

1. Allow the microphone in nginx. In the live site file, change `microphone=()` to `microphone=(self)` in the `Permissions-Policy` line of `location /`, as in [the tracked copy](../nginx/sites-enabled/erp.zetaclantech.com). Then run `nginx -t` and reload nginx. With `microphone=()`, Chrome refuses every recording, whatever the cashier allows.
2. On the server, download and verify the model and build the image, as in steps 1 and 2 of [Run locally](#run-locally). Then start the worker beside the application container, `deploy-moqui-1`.

   ```sh
   docker run -d --name zenith-voice-asr --restart unless-stopped \
     --network container:deploy-moqui-1 \
     --mount type=bind,src=/absolute/path/to/model,dst=/model,readonly \
     zenith-voice-worker
   ```

3. Restart the worker after every application restart and server reboot. The worker shares the application's network and loses it when the application restarts.

   ```sh
   docker restart zenith-voice-asr
   ```

   A promote or rollback with `build-from-git.sh` replaces the application container, and a restart is then not enough. Run `docker rm -f zenith-voice-asr` and repeat the `docker run` command from step 2.

To check, open **Voice billing** in Tenant Detail, which must say "The microphone is on in POS, KOT and Direct Purchase." Then record one item in POS.

## Direct Purchase

Open **Purchase → Direct Purchase** and select the microphone beside product search. Start with “supplier” and the saved vendor name, or choose the vendor before recording. Say the product, quantity and the buying price per catalog unit. For example, say “supplier Ravi Stores, next, rice two kilos rate 80, next, sugar 500 grams rate 45”. Review the vendor, product, converted quantity and unit price. If the vendor name is unclear, choose from the suggested matches. Enter any prices the recording missed. **Add to purchase** fills the current entry. **Receive stock** saves it using the usual location, GST, batch and invoice checks.
