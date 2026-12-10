# rabbit (RabbitAhead)

Loja, painel admin e API da RabbitAhead. **Este repositório é a fonte oficial.** Toda mudança entra aqui antes de ser publicada. Assim ninguém publica uma versão antiga por cima da de outra pessoa.

Versão atual: **V69.49**, a integração da V69.47 (Funil, Sincronizar rabbit-lots, Esqueci a senha, Minha Conta) com a V69.48 (situação na loja, capa, prévia da página Contas, card "Em reposição").

## Estrutura

| Pasta | O que é | Onde roda |
|---|---|---|
| `backend/` | API: Cloudflare Worker + D1 + R2 | `rabbitahead-api` (produção), `rabbitahead-api-teste` (teste) |
| `admin/` | Painel administrativo | Pages `rabbitahead-admin` |
| `loja/` | Loja | Pages `rabbitahead-store` |

### Sobre o backend
- `backend/index.js` é o código que roda e que é publicado. **Edite este arquivo.**
- `backend/src-recuperado/` é o código-fonte antigo, recuperado de um source map. Está **desatualizado**: por exemplo, não tem o `/admin/funnel` nem as rotas da V69.48. Serve só como referência de leitura.
- `backend/migrations/`: faltam a 0005 (premium) e a 0006, que não foram encontradas. O banco de produção já tem essas tabelas.

## Regra de publicação

1. **Sempre publique primeiro no TESTE.** Produção só depois de testar e aprovar.
2. Antes de publicar, rode `git pull`. Publique sempre a partir deste repositório, nunca de uma pasta solta no computador.
3. Depois de publicar em produção, faça commit e push na `main`.

### Teste

As cópias de teste precisam apontar para a API de teste. A troca é feita numa cópia temporária, nunca no repositório:

```
rabbitahead-api.marcianokaue4.workers.dev  ->  rabbitahead-api-teste.marcianokaue4.workers.dev
```

```bash
cd backend
npx wrangler deploy -c wrangler.teste.toml
npx wrangler pages deploy <copia-admin-com-api-de-teste> --project-name rabbitahead-admin --branch teste
npx wrangler pages deploy <copia-loja-com-api-de-teste>  --project-name rabbitahead-store --branch teste
```

URLs: `https://teste.rabbitahead-admin.pages.dev` e `https://teste.rabbitahead-store.pages.dev`.

O teste não tem PIX, e-mail nem R2: o "Esqueci a senha", a geração do PIX e o envio de capa respondem "indisponível". O `LOTS_DB` do teste aponta para o rabbit-lots **real**, e o worker só pode fazer SELECT nele.

### Produção (só depois de aprovado)

```bash
cd backend
npx wrangler deploy                      # usa wrangler.toml
npx wrangler pages deploy ../admin --project-name rabbitahead-admin --branch main
npx wrangler pages deploy ../loja  --project-name rabbitahead-store --branch main
```

Migrations novas devem ser aplicadas antes, primeiro no banco de teste:

```bash
npx wrangler d1 execute rabbitahead-db-teste --remote --file migrations/XXXX.sql
npx wrangler d1 execute rabbitahead-db --remote --file migrations/XXXX.sql
```

## Segredos

Nunca vão para o repositório. Ficam no Cloudflare (`npx wrangler secret put NOME`): `AUTH_SECRET`, `TICHUPAY_API_KEY`, `TICHUPAY_WEBHOOK_SECRET`, `GMAIL_SCRIPT_URL` e `GMAIL_SCRIPT_KEY` (ou `GMAIL_USER` e `GMAIL_APP_PASSWORD`).

## Padrões de segurança (não quebrar)
- SQL sempre com `?` e `.bind()`. Nunca concatene valores vindos do usuário.
- HTML montado com `innerHTML` sempre passa por `esc()`/`safe()`. Fora isso, use `textContent`.
- Rotas `/admin/*` sempre passam por `requireAdmin`.
- Uploads são validados pelos bytes do arquivo (PNG, JPG, WEBP ou ZIP).
- O preço sempre vem do banco, nunca do navegador.
