const formatador = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Luanda", year: "numeric", month: "2-digit", day: "2-digit",
});

/** Data de hoje (Africa/Luanda) no formato AAAA-MM-DD. */
export const dataLuanda = (data = new Date()) => formatador.format(data);

/** Lista de datas (AAAA-MM-DD) dos ultimos N dias, terminando hoje. */
export function ultimosDias(dias) {
  const lista = [];
  for (let i = dias - 1; i >= 0; i -= 1) {
    lista.push(dataLuanda(new Date(Date.now() - i * 86400000)));
  }
  return lista;
}
