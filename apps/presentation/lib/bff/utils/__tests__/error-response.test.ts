/**
 * @jest-environment node
 */
import { handleErrorResponse } from '../error-response'

describe('handleErrorResponse', () => {
  it("answers a refused input with the BFF's fixed message", async () => {
    const response = Response.json(
      {
        statusCode: 400,
        message: 'Validation failed',
        issues: [
          {
            code: 'too_big',
            path: ['email'],
            message: 'Too big: expected string to have <=255 characters',
          },
        ],
      },
      { status: 400 }
    )

    await expect(handleErrorResponse(response)).resolves.toEqual({
      success: false,
      statusCode: 400,
      message: 'Validation failed',
    })
  })
})
