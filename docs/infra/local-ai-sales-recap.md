# Video analysis and local sales recaps

The supplied clip runs 45.96 seconds. The timeline comes from the on-screen captions and graphics.

| Time | What the clip shows | What the evidence supports |
| --- | --- | --- |
| 00:00–00:08 | A shrinking orange character, a microSD card labelled Claude and a chart claiming 94% retention on software engineering | The opening uses Claude as a visual analogy. PrismML compared Bonsai 2.5 with its Qwen3.8-27B FP16 baseline. SWE-bench Verified was 75.6 versus 80.6 in the publisher's evaluation. The 94% is a ratio of those scores. |
| 00:08–00:17 | Bonsai 2.5 branding, a coding session, a graphics card and a stack of RAM | The clip contrasts local inference with larger hardware requirements. Fit and speed still depend on the model file, runtime, context, and free RAM or VRAM. |
| 00:17–00:27 | Weights illustrated as −1, 0 and +1, followed by a 27B parameter model shrinking roughly 9× | These are ternary weights. The 5.93 GB PTQ1_0 file is about 9.1× smaller than the 53.8 GB FP16 weights. Scales and other tensors add storage overhead. Model weights are only part of runtime memory. |
| 00:27–00:39 | Local coding, bug fixing, document analysis and an unplugged model API | The clip demonstrates the idea of running inference without a cloud service. Model quality, external tools and runtime networking must be evaluated separately. The POS pilot uses a read-only aggregate report with no tools supplied to the model. |
| 00:39–00:46 | Phone imagery, a GGUF download and an Apache 2.0 badge | The model card lists Apache 2.0 for the weights. Phone support depends on the model variant and runtime. PrismML's earlier iPhone claim was for its 1-bit Bonsai 27B release and does not establish support for this particular 2.5 ternary GGUF on an arbitrary iPhone. |

Sources: [PrismML’s Bonsai 2.5 release and benchmark tables](https://prismml.com/news/bonsai-2-5-27b), [Bonsai 2.5 GGUF model card](https://huggingface.co/prism-ml/Ternary-Bonsai-2.5-27B-GGUF), and [PrismML’s earlier 1-bit Bonsai 27B release](https://prismml.com/news/bonsai-27b).

## Cloud pilot in Zenith ERP

The pilot sits under **POS → Daily Summary → Draft sales recap**. It is enabled for one organization chosen by the deployer. The model receives the selected date, gross sales, discounts, returns, net sales, tax, bill total, transaction count, and aggregate tender totals, read server-side from the same report service as the page. The report continues to calculate the official figures. Verify the model's draft against those figures.

Run the inference server on the cloud machine in the same network namespace as the Moqui service. With Docker Compose, add an inference sidecar to the deployment's existing override. Use a pinned llama.cpp server image that supports the chosen GGUF, and provision the weights on the cloud server before enabling the pilot.

~~~yaml
services:
  moqui:
    environment:
      ZENITH_LOCAL_AI_ORG: ${ZENITH_LOCAL_AI_ORG:-}
      ZENITH_LOCAL_AI_MODEL: ${ZENITH_LOCAL_AI_MODEL:-}
      ZENITH_LOCAL_AI_PORT: "18080"
  zenith-inference:
    image: ${ZENITH_LOCAL_AI_IMAGE:?Set a pinned llama.cpp server image}
    network_mode: service:moqui
    restart: unless-stopped
    volumes:
      - "${ZENITH_LOCAL_AI_GGUF:?Set the host path to the GGUF}:/models/sales.gguf:ro"
    command: ["-m", "/models/sales.gguf", "--alias", "${ZENITH_LOCAL_AI_MODEL:-zenith-sales}", "--host", "127.0.0.1", "--port", "18080", "-c", "4096", "-np", "1", "--reasoning", "off"]
~~~

1. Start with a 2B or 4B text model and measure inference latency and container memory alongside normal POS traffic on staging. The 27B model file alone is about 5.93 GB in PTQ1_0 and needs additional memory for runtime buffers and context. [Bonsai 2 family](https://prismml.com/news/bonsai-2-family)
2. Set the deployment environment variables in the cloud deployment's own configuration. Set the organization ID for the pilot and use the same model alias on both services. The loopback listener above uses a separate port from Moqui and requires no published inference port. [llama.cpp server documentation](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
3. On a disposable tenant, verify that the action appears only for the selected organization, the selected date matches the recap, and the report remains usable when the model is stopped. Review the model runtime's logging and give the model container an explicit memory and CPU budget before promoting the pilot.
4. To turn off the recap, unset ZENITH_LOCAL_AI_ORG or ZENITH_LOCAL_AI_MODEL and recreate the Moqui service with its deployment configuration. When recreating Moqui, recreate the sidecar too so both share the current network namespace.

The standard llama.cpp build needs b11556 or later to run the Bonsai 2.5 Q2_0 pack. The PTQ1_0 and PQ2_0 files require a compatible PrismML build. [Bonsai 2.5 GGUF runtime requirements](https://huggingface.co/prism-ml/Ternary-Bonsai-2.5-27B-GGUF)
