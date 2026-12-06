import { beforeEach } from "vitest";

// Vale pra TODO arquivo de teste (`setupFiles` em vite.config.ts). Vários testes daqui são contas síncronas de segundos
// (duelos de bot, mundo inteiro, densidade). O vitest encadeia um teste no outro sem devolver a vez ao laço de eventos;
// passando de 60 s seguidos, o worker não responde ao processo pai e a corrida sai com erro mesmo com tudo passando
// ("Timeout calling onTaskUpdate"). Já aconteceu em arquivo que ninguém tinha marcado (game.test.ts, 73 s com a
// máquina carregada), por isso a regra mora aqui e não em cada arquivo. Um setTimeout antes de cada teste devolve a vez.
beforeEach(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
