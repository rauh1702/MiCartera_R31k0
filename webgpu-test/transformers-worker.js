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
      self.postMessage({ type: "loaded", message: "Modelo inicializado correctamente con CPU/WASM en Worker." });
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
        { role: "system", content: "Eres un analista financiero prudente. Responde en español. Distingue QoQ (trimestre contra trimestre anterior) de YoY (mismo trimestre del año anterior). Calcula solo con datos suministrados y declara qué no puede concluirse." },
        { role: "user", content: "Datos: ingresos del trimestre actual 28.046 millones USD; ingresos del trimestre anterior 28.236 millones USD; beneficio neto actual 787 millones USD. No tenemos ingresos del mismo trimestre del año anterior, deuda, caja ni flujo de caja.\n1) Calcula variación QoQ. 2) ¿Puedes calcular YoY? 3) ¿Puedes concluir que la situación financiera es sólida? 4) ¿Qué datos faltan para valorar la empresa? No inventes." }
      ];
      const start = performance.now();
      self.postMessage({ type: "status", message: "Generando en segundo plano. La página debería seguir respondiendo; puede tardar varios minutos." });
      const out = await generator(messages, { max_new_tokens: 96, do_sample: false });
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
