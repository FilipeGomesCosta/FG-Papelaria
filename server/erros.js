export class ErroHttp extends Error {
  constructor(status, mensagem, detalhes) {
    super(mensagem);
    this.status = status;
    this.detalhes = detalhes;
  }
}

export const naoEncontrado = (msg = 'Não encontrado.') => new ErroHttp(404, msg);
export const invalido = (msg, detalhes) => new ErroHttp(400, msg, detalhes);
export const naoAutorizado = (msg = 'Faça login para continuar.') => new ErroHttp(401, msg);
