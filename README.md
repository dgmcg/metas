# Sistema de Metas dos Contratos de Gestão

Sistema da DGMCG/SES-PE para indicadores e metas dos contratos de gestão com OSS: fichas técnicas, acervo contratual, fiscalização da CTAI, parecer trimestral, monitoramento e descontos.

**Situação:** Fase 6 (descontos: apontamentos gerados do parecer validado, valor em R$ sobre o repasse mensal, notificação, defesa, recurso hierárquico, aplicação e compensação automática do art. 15-A), sobre a Fase 5 (monitoramento: semáforo, IGQ mensal, ranking por tipo de serviço e alertas por regras objetivas, só com dado validado), sobre a Fase 4 (fiscalização CTAI: lançamento mensal, conferência, parecer trimestral, validação, retificação e importação de pareceres antigos em PDF), a Fase 3 (acervo contratual e quadro de indicadores de cada contrato), a Fase 2 (catálogo de indicadores e fichas técnicas) e a Fase 1 (login, usuários com matriz de acesso, cadastros base, calendário de prazos e auditoria).

## Como está montado

| Parte | Onde fica | Observação |
|---|---|---|
| Tela (React + TypeScript) | este repositório, publicado no GitHub Pages | o GitHub faz o build na nuvem; nada é instalado no computador |
| Banco e regras de segurança | Supabase (PostgreSQL) | arquivos em `supabase/sql`, colados no SQL Editor |
| Função de servidor | Supabase Edge Functions | `supabase/functions/admin-usuarios`, colada no editor do Supabase |
| PDFs | SEI ou Google Drive da conta do sistema | o navegador lê o PDF; o banco guarda o texto, o link e a impressão digital (SHA-256) |

## Segurança

- O repositório é público. Ele **não contém** dados nem senhas.
- O site usa só o endereço do projeto e a chave **publishable** (ou *anon*), que são públicas por natureza.
- Quem protege os dados é o banco: todas as tabelas têm RLS e negam tudo por padrão.
- A chave secreta (`service_role` / `sb_secret_...`) fica só nas variáveis da função no Supabase. A publicação **falha de propósito** se alguém tentar usá-la no site.
- Toda inclusão, alteração e exclusão fica registrada na tabela `auditoria`, que ninguém pode editar.
- Testes de segurança: `003_teste_seguranca.sql` (16 verificações), `005_teste_catalogo.sql` (20), `008_teste_acervo.sql` (16), `010_teste_fiscalizacao.sql` (16), `012_teste_importacao.sql` (10), `014_teste_monitoramento.sql` (6), `016_teste_descontos.sql` (12) e `018_teste_historico.sql` (7). Nenhum grava nada.
- Trimestre validado fica travado no banco. Correção só por retificação, que guarda a versão anterior e gera o quadro “Onde se lê / Leia-se”. Pontos e resultados são calculados pelo banco, não pela tela.
- Quadro de indicadores do contrato só vira contratual ligado a um documento do acervo, com fichas aprovadas e IGQ somando 100. Depois disso fica congelado; mudança vira nova versão, e o sistema guarda qual quadro valia em cada data.
- Ficha técnica só muda em rascunho. Versão aprovada fica congelada; mudança vira nova versão.
- Toda ficha precisa da aprovação do **Gerente de Processos** e da **Coordenação de Modelagem Técnica**, por pessoas diferentes. A regra está no banco, não só na tela.

## Variáveis no GitHub

Em *Settings › Secrets and variables › Actions › Variables*:

| Nome | Valor |
|---|---|
| `VITE_SUPABASE_URL` | endereço do projeto Supabase |
| `VITE_SUPABASE_KEY` | chave publishable (`sb_publishable_...`) ou anon |
| `VITE_AMBIENTE` | `teste` ou `producao` |

## Ordem dos arquivos SQL

1. `001_fundacao.sql`: tabelas, funções, regras de segurança, calendário-base.
2. `002_primeiro_admin.sql`: transforma o seu login no primeiro administrador.
3. `003_teste_seguranca.sql`: confere as permissões (pode rodar quantas vezes quiser).
4. `004_catalogo.sql`: catálogo de indicadores, versões das fichas, metas e pontuação, aprovação dupla.
5. `005_teste_catalogo.sql`: confere o catálogo e o fluxo de aprovação (pode rodar quantas vezes quiser).
6. `006_carga_fichas_11TA.sql`: carga inicial com as 16 fichas do 11º TA do HMA, em rascunho. **Não fica neste repositório**: traz anotações internas de revisão e é entregue à parte, só para rodar no Supabase.
7. `007_acervo_contratos.sql`: acervo (documentos com texto e busca) e quadro de indicadores de cada contrato.
8. `008_teste_acervo.sql`: confere o acervo, a formalização e as vigências (pode rodar quantas vezes quiser).
9. `009_fiscalizacao.sql`: trimestres, entregas dos relatórios, resultados mensais, cálculo de pontos e IGQ, validação e retificação.
10. `010_teste_fiscalizacao.sql`: confere cálculos, travas, permissões e retificação (pode rodar quantas vezes quiser).
11. `011_importacao_pareceres.sql`: registro dos pareceres antigos importados em PDF (texto com busca e impressão digital do arquivo).
12. `012_teste_importacao.sql`: confere permissões, travas, busca e auditoria da importação (pode rodar quantas vezes quiser).
13. `013_monitoramento.sql`: leitura dos resultados validados (última validação de cada trimestre) para o painel.
14. `014_teste_monitoramento.sql`: confere que o painel só enxerga dado validado e respeita as permissões (pode rodar quantas vezes quiser).
15. `015_descontos.sql`: repasse mensal por contrato, apontamentos de desconto, fluxo (notificação, defesa, recurso, aplicação) e compensação de produção.
16. `016_teste_descontos.sql`: confere geração, valores, fluxo, compensação, retificação e permissões (pode rodar quantas vezes quiser).
17. `017_historico_descontos.sql`: importação do histórico de descontos da planilha do AppSheet (de-para de unidades, itens com as etapas registradas).
18. `018_teste_historico.sql`: confere a importação, a repetição sem duplicar e o desfazer (pode rodar quantas vezes quiser).

`000_limpar_fase1.sql` apaga o que o 001 criou (sem apagar logins), para rodar o 001 de novo do zero. Só no projeto de teste.

## Fases

1. Fundação · concluída
2. Catálogo de indicadores e fichas técnicas · concluída
3. Acervo e aplicação ao contrato · concluída
4. Fiscalização mensal, parecer, validação e importação de pareceres antigos em PDF · concluída
5. Monitoramento · concluída
6. Descontos · **atual**
