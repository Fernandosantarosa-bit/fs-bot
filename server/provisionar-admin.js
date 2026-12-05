import { provisionarAdministradorPlataforma } from "./services/plataforma.js";

const nome = process.env.FS_ADMIN_NOME;
const email = process.env.FS_ADMIN_EMAIL;
const palavraPasse = process.env.FS_ADMIN_PALAVRA_PASSE;
const empresaNome = process.env.FS_PLATAFORMA_NOME;
const substituir = process.env.FS_ADMIN_SUBSTITUIR_PALAVRA_PASSE === "1";

if (!nome || !email || !palavraPasse) {
  console.error(
    [
      "Provisionamento recusado: faltam dados.",
      "Defina FS_ADMIN_NOME, FS_ADMIN_EMAIL e FS_ADMIN_PALAVRA_PASSE no ambiente.",
      "Opcional: FS_PLATAFORMA_NOME e FS_ADMIN_SUBSTITUIR_PALAVRA_PASSE=1.",
      "Nunca coloque estes valores no código ou no repositório.",
    ].join("\n"),
  );
  process.exit(1);
}

try {
  const resultado = provisionarAdministradorPlataforma({
    nome,
    email,
    palavraPasse,
    empresaNome: empresaNome || undefined,
    substituirPalavraPasse: substituir,
  });
  console.log(
    resultado.existente
      ? `Administrador FS já existente e activo: ${resultado.email}`
      : `Administrador FS provisionado: ${resultado.email}`,
  );
  console.log(`Empresa de plataforma: ${resultado.empresaId}`);
  console.log("A palavra-passe não é apresentada nem guardada em texto simples.");
} catch (erro) {
  console.error(`Provisionamento falhou: ${erro.message}`);
  process.exitCode = 1;
}
