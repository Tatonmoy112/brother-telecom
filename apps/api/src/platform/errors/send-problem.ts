import type { Problem } from "@bt/contracts";
import type { Response } from "express";

/** Sends an error body in the one format of the API (docs/07-api-specification.md §1.4). */
export const sendProblem = (response: Response, problem: Problem): void => {
  response.status(problem.status).type("application/problem+json").send(JSON.stringify(problem));
};
