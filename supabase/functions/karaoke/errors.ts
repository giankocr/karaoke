/** Error con un mensaje que sí se le puede mostrar a la persona. */
export class UserError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
