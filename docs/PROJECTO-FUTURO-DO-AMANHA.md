# PROJECTO FUTURO DO AMANHÃ – FS TRADING

## Auditoria inicial do repositório

Repositório de origem: `Fernandosantarosa-bit/fs-bot`
Branch de trabalho: `projecto-futuro-do-amanha`
Branch original preservada: `main`

### Estado encontrado

A aplicação actual é o LUGAFARMA SOFT, um ERP farmacêutico. A stack identificada inclui:

- React 18, TypeScript, Vite e Tailwind CSS.
- Node.js 22+, Express e API própria.
- Persistência SQLite e suporte a ligação PostgreSQL através de variável de ambiente.
- Autenticação JWT e bcrypt.
- PWA, service worker e IndexedDB.
- Rotas administrativas, serviços, testes e migrações SQL.

Existem módulos de farmácias, medicamentos, stock, vendas, facturação, utilizadores, administração da FS TRADING e suporte.

### Decisão de migração

1. Trabalhar numa branch separada, mantendo a branch `main` intacta.
2. Preservar histórico Git, configurações de deploy e mecanismos de autenticação que possam ser reutilizados.
3. Não executar scripts de reset nem apagar bases de dados.
4. Não expor nem copiar segredos de ambiente.
5. Isolar e substituir gradualmente os módulos específicos do ERP farmacêutico.
6. Criar um domínio de dados próprio para candidatos, inscrições, pagamentos e comprovativos.
7. Só considerar um pagamento confirmado após validação administrativa ou confirmação de uma integração autorizada.

### Identidade e dados confirmados

- Nome: PROJECTO FUTURO DO AMANHÃ – FS TRADING
- Curso: Criação de Aplicativos, Websites e Sites com Inteligência Artificial
- Frase: Conhecimento hoje, sucesso amanhã!
- Local: Gabela – Aricanga
- Início: 27 de Dezembro de 2026
- Fim das inscrições: 26 de Dezembro de 2026, às 23h59 (Africa/Luanda)
- Inscrição: 1.000 Kz
- Curso: 13.000 Kz
- Certificado: 2.000 Kz
- WhatsApp: +244 942 251 163, +244 936 466 435, +244 959 631 803
- Express: +244 925 185 142
- Titular: Mauro João Domingos Pedro
- Referência de pagamento indicada como IBAM: 000600005793820230266

**Atenção:** confirmar se a referência IBAM é IBAN ou número de conta antes de a apresentar como IBAN.

### Próximas etapas técnicas

- Auditar componentes, rotas, serviços e middleware que podem ser reaproveitados.
- Definir o novo esquema de dados e as políticas de acesso.
- Implementar primeiro a página institucional e o fluxo de inscrição.
- Implementar a área do candidato e o painel administrativo.
- Testar build, autenticação, validações e fluxos de pagamento antes de publicar.
