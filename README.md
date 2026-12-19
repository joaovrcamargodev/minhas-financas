# Minhas Finanças

Controle financeiro pessoal: receitas, despesas (recorrentes, variáveis e parceladas), contas, cartão, dívidas, metas e investimentos, com previsão de saldo. Funciona como app no iPhone (Compartilhar > Adicionar à Tela de Início) e no desktop.

- Front: React + Vite, publicado no GitHub Pages pela Action em `.github/workflows/deploy.yml` (branch `gh-pages`).
- Banco e login: Supabase. O esquema e as regras de acesso (RLS) estão em `supabase/schema.sql`.
- Regras de cálculo: `src/rules.ts`, com testes em `src/rules.test.ts`.

```
npm install
npm run dev     # desenvolvimento
npm test        # testes das regras
npm run build   # gera dist/
```

## Segurança

A chave do Supabase que aparece no código é a chave publicável: ela só identifica o projeto. Os dados ficam protegidos pelo login e pelo RLS: cada linha tem `user_id` e o banco só entrega linhas do usuário logado. Sem login, nenhuma tabela `fin_` é acessível.
