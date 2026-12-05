# Sistema de Análise Curricular — Spring Boot

## Tecnologias
- Java 17, Spring Boot 3.4.3, Spring MVC, Thymeleaf, Spring Data JPA e Maven
- H2 em arquivo (`./data/analise_curricular_db`)
- Apache POI para exportação `.xlsx`

## Executar no Eclipse
1. Extraia o ZIP.
2. Eclipse: **File > Import > Existing Maven Projects** e selecione a pasta do projeto.
3. Aguarde o Maven baixar as dependências.
4. Execute `AnaliseCurricularApplication.java` como **Java Application** ou `mvn spring-boot:run`.
5. Acesse http://localhost:8080.

Console H2: http://localhost:8080/h2-console
- JDBC URL: `jdbc:h2:file:./data/analise_curricular_db`
- User: `sa`
- Password: (vazio)

## Persistência
Os protocolos são gravados em `protocolos`, com o estado completo serializado em JSON para preservar avaliações, ajustes manuais, tópicos remanejados, histórico e demais dados do fluxo original. Os dados de identificação do aluno e as disciplinas de origem também são materializados em tabelas próprias (`alunos` e `disciplinas_origem`).

## API
- `GET /api/protocolos` — lista protocolos
- `GET /api/protocolos/{numero}` — carrega protocolo
- `POST /api/protocolos` — cria/atualiza protocolo
- `DELETE /api/protocolos/{numero}` — exclui protocolo
- `GET /api/protocolos/{numero}/excel` — baixa Excel com dados do protocolo

O botão de exportação individual Excel do sistema original continua disponível no navegador. Também existe uma exportação gerada pelo servidor a partir dos dados persistidos.

## Observações importantes
- A integração Google Sheets foi desativada; não há chamadas de sincronização externa.
- O mecanismo original de análise e as matrizes PPC 2019/2025 foram mantidos no JavaScript separado para evitar alterar a regra de compatibilidade durante a migração inicial.
- O estado detalhado do protocolo fica persistido no H2. A tabela `disciplinas_origem` contém os dados tabulares básicos das disciplinas de origem; os detalhes de confronto e decisão permanecem no JSON do protocolo para preservar fielmente o fluxo do sistema legado.
- Para uso institucional, configure autenticação, perfis de acesso, cópias de segurança e revisão da regra de análise antes de produção.
