import { pipeline, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";

let generator = null;
let busy = false;

// Datos de prueba en millones USD. Los cálculos se realizan en JavaScript,
// no se delegan al modelo de lenguaje.
const financialData = {
  revenueCurrent: 28046,
  revenuePreviousQuarter: 28236,
  netIncomeCurrent: 787,
  revenueSameQuarterPreviousYear: null,
  debt: null,
  cash: null,
  cashFlow: null,
  currentPrice: null,
  valuationMultiples: null
};

const qoqPercent = (
  (financialData.revenueCurrent - financialData.revenuePreviousQuarter) /
  financialData.revenuePreviousQuarter
) * 100;

const verifiedCalculations = {
  qoqPercent,
  qoqFormula: `(28.046 - 28.236) / 28.236 × 100 = ${qoqPercent.toFixed(3)}%`,
  yoyAvailable: financialData.revenueSameQuarterPreviousYear !== null
};

self.onmessage = async (event) => {
  const { type } = event.data || {};
  if (type === "load") {
    if (busy || generator) return;
    busy = true;
    try {
      self.postMessage({ type: "log", message: "Inicializando Transformers.js en un hilo de trabajo (Worker)." });
      env.allowLocalModels = false;
      env.backends.onnx.wasm.numThreads = 1;
      self.postMessage({ type: "log", message: "ONNX Runtime configurado con un solo hilo WASM." });
      generator = await pipeline("text-generation", "onnx-community/Qwen2.5-0.5B-Instruct", {
        dtype: "q4",
        device: "wasm",
        progress_callback: (p) => {
          if (p.status === "progress" && p.total) {
            self.postMessage({
              type: "progress",
              file: p.file || "modelo",
              value: Math.round(p.loaded / p.total * 100)
            });
          } else if (p.status === "initiate") {
            self.postMessage({ type: "status", message: "Preparando " + (p.file || "archivos") + "…" });
          } else if (p.status === "done") {
            self.postMessage({ type: "log", message: "Descargado: " + (p.file || "archivo") });
          }
        }
      });
      self.postMessage({ type: "loaded", message: "Qwen2.5 0.5B inicializado correctamente con CPU/WASM en Worker." });
    } catch (e) {
      generator = null;
      self.postMessage({ type: "error", message: "FALLO DE CARGA: " + (e.stack || e.message || e) });
    } finally {
      busy = false;
    }
    return;
  }

  if (type === "generate") {
    if (!generator || busy) return;
    busy = true;
    try {
      const messages = [
        {
          role: "system",
          content: "Eres un analista financiero que interpreta datos ya calculados. No hagas operaciones aritméticas ni recalcules porcentajes: confía en los cálculos verificados que recibes. No confundas QoQ (trimestre contra trimestre anterior) con YoY (mismo trimestre del año anterior). No inventes cifras. Si faltan datos, indícalo expresamente. Responde en español, de forma breve y ordenada."
        },
        {
          role: "user",
          content: `Analiza estos datos de una empresa (millones USD). Los cálculos numéricos ya han sido realizados y verificados por el programa:

INGRESOS:
- Trimestre actual: ${financialData.revenueCurrent.toLocaleString("es-ES")}
- Trimestre inmediatamente anterior: ${financialData.revenuePreviousQuarter.toLocaleString("es-ES")}
- Variación QoQ calculada por JavaScript: ${verifiedCalculations.qoqPercent.toFixed(3)}%
- Fórmula verificada: ${verifiedCalculations.qoqFormula}
- Ingresos del mismo trimestre del año anterior: NO DISPONIBLES; por tanto, YoY no se puede calcular.

OTROS DATOS:
- Beneficio neto del trimestre actual: ${financialData.netIncomeCurrent} millones USD.
- Deuda: NO DISPONIBLE.
- Caja/efectivo: NO DISPONIBLE.
- Flujo de caja: NO DISPONIBLE.
- Precio actual y múltiplos de valoración: NO DISPONIBLES.

Responde exactamente con estos apartados:
1. Evolución trimestral: interpreta el QoQ proporcionado sin recalcularlo.
2. Evolución interanual: explica por qué no se puede calcular YoY.
3. Solidez financiera: indica qué puede y qué no puede concluirse con los datos disponibles.
4. Información pendiente: enumera los datos relevantes que faltan.

No repitas la fórmula ni intentes hacer operaciones. No llames sólida o insolvente a la empresa sin datos suficientes. No añadas cifras ni hechos externos.`
        }
      ];
      const start = performance.now();
      self.postMessage({
        type: "status",
        message: "Analizando los datos. Los cálculos financieros ya están verificados por JavaScript."
      });
      const out = await generator(messages, {
        max_new_tokens: 180,
        do_sample: false,
        repetition_penalty: 1.08
      });
      const generated = out?.[0]?.generated_text;
      let answer = "";
      if (Array.isArray(generated)) {
        answer = generated.slice(messages.length).map(x => x.content || "").join("\n");
      } else if (typeof generated === "string") {
        answer = generated;
      } else {
        answer = JSON.stringify(out);
      }
      self.postMessage({
        type: "result",
        answer: answer || JSON.stringify(out),
        calculations: verifiedCalculations,
        seconds: ((performance.now() - start) / 1000).toFixed(1)
      });
    } catch (e) {
      self.postMessage({ type: "error", message: "FALLO DE GENERACIÓN: " + (e.stack || e.message || e) });
    } finally {
      busy = false;
    }
  }
};
