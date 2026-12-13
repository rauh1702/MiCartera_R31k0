import { pipeline, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";

let generator = null;
let busy = false;

self.onmessage = async (event) => {
  const { type } = event.data || {};
  if (type === "load") {
    if (busy || generator) return;
    busy = true;
    try {
      self.postMessage({ type: "log", message: "Inicializando Transformers.js en un hilo de trabajo (Worker)." });
      env.allowLocalModels = false;
      // Reduce el uso de memoria y evita la creación de varios hilos WASM.
      // Debe configurarse antes de crear la sesión ONNX.
      env.backends.onnx.wasm.numThreads = 1;
      self.postMessage({ type: "log", message: "ONNX Runtime configurado con un solo hilo WASM." });
      generator = await pipeline("text-generation", "onnx-community/Qwen2.5-1.5B-Instruct", {
        dtype: "q4f16",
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
      self.postMessage({ type: "loaded", message: "Modelo inicializado correctamente con CPU/WASM (un hilo) en Worker." });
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
        { role: "system", content: "Eres un analista financiero. Responde en español, de forma breve y ordenada. Sigue exactamente las definiciones: QoQ porcentual = (ingresos del trimestre actual - ingresos del trimestre inmediatamente anterior) / ingresos del trimestre inmediatamente anterior × 100. YoY = comparación con el mismo trimestre del año anterior; nunca uses el trimestre inmediatamente anterior para calcular YoY. No confundas diferencia absoluta con porcentaje. No inventes datos. Si falta un dato, responde NO DISPONIBLE y explica cuál falta. Distingue hechos, cálculos y conclusiones." },
        { role: "user", content: "DATOS (millones USD): ingresos Q actual = 28.046; ingresos Q inmediatamente anterior = 28.236; beneficio neto Q actual = 787. No se proporcionan ingresos del mismo trimestre del año anterior, deuda, efectivo/caja ni flujo de caja.\n\nResponde con estos cuatro apartados y no añadas otros:\n1. QoQ porcentual: escribe la operación completa usando (28.046 - 28.236) / 28.236 × 100 y da el resultado en %.\n2. YoY: indica si se puede calcular. Si no, di que falta el ingreso del mismo trimestre del año anterior. No calcules una división con el trimestre anterior.\n3. Solidez financiera: indica si puede concluirse con estos datos. No afirmes que la empresa es sólida o insolvente sin balance y flujos de caja.\n4. Datos que faltan para valorar: enumera deuda, caja, flujo de caja, evolución interanual y métricas de valoración/ precio actual con fecha.\nSé preciso y no inventes ninguna cifra." }
      ];
      const start = performance.now();
      self.postMessage({ type: "status", message: "Generando en segundo plano. La página debería seguir respondiendo; puede tardar varios minutos." });
      const out = await generator(messages, { max_new_tokens: 220, do_sample: false, repetition_penalty: 1.08 });
      const generated = out?.[0]?.generated_text;
      let answer = "";
      if (Array.isArray(generated)) answer = generated.slice(messages.length).map(x => x.content || "").join("\n");
      else if (typeof generated === "string") answer = generated;
      else answer = JSON.stringify(out);
      self.postMessage({
        type: "result",
        answer: answer || JSON.stringify(out),
        seconds: ((performance.now() - start) / 1000).toFixed(1)
      });
    } catch (e) {
      self.postMessage({ type: "error", message: "FALLO DE GENERACIÓN: " + (e.stack || e.message || e) });
    } finally {
      busy = false;
    }
  }
};
