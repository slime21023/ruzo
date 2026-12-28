/** Filters change a copy, because the headers of some responses, such as those of `fetch`, are read-only. */
export const copyResponse = (response: Response): Response => new Response(response.body, response)
