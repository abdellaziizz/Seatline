// MSW: a fake API for component tests. Tests add handlers with server.use().
import { setupServer } from "msw/node";

export const server = setupServer();
