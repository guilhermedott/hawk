import type { Asset, Ticket } from './dashboard-types';

export type LoginFormValues = {
  email: string;
  password: string;
};

export type LoginFormErrors = Partial<Record<keyof LoginFormValues, string>>;

export type RegisterFormValues = {
  name: string;
  surname: string;
  birthDate: string;
  email: string;
  password: string;
  confirm: string;
};

export type RegisterFormErrors = Partial<Record<keyof RegisterFormValues | 'terms', string>>;

export type AssetFormValues = {
  tag: string;
  name: string;
  type: Asset['type'];
  department: string;
  responsible: string;
  notes: string;
};

export type AssetFormErrors = Partial<Record<keyof AssetFormValues, string>>;

export type TicketFormValues = {
  assetId: string;
  title: string;
  description: string;
  priority: Ticket['priority'];
};

export type TicketFormErrors = Partial<Record<keyof TicketFormValues, string>>;

const EMAIL_REGEX = /^\S+@\S+\.\S+$/;
const ASSET_TAG_REGEX = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
const VALID_ASSET_TYPES: Asset['type'][] = ['computer', 'notebook', 'server', 'switch'];
const VALID_PRIORITIES: Ticket['priority'][] = ['low', 'medium', 'high', 'critical'];

export function validateLoginForm(values: LoginFormValues): LoginFormErrors {
  const errors: LoginFormErrors = {};

  if (!values.email.trim()) {
    errors.email = 'Informe seu e-mail';
  } else if (!EMAIL_REGEX.test(values.email.trim())) {
    errors.email = 'Informe um e-mail válido';
  }

  if (!values.password) {
    errors.password = 'Informe a senha';
  }

  return errors;
}

export function validateRegisterForm(
  values: RegisterFormValues,
  acceptedTerms: boolean,
): RegisterFormErrors {
  const errors: RegisterFormErrors = {};

  if (!values.name.trim()) {
    errors.name = 'Informe seu nome';
  } else if (values.name.trim().length < 2) {
    errors.name = 'O nome deve ter pelo menos 2 caracteres';
  }

  if (!values.surname.trim()) {
    errors.surname = 'Informe seu sobrenome';
  } else if (values.surname.trim().length < 2) {
    errors.surname = 'O sobrenome deve ter pelo menos 2 caracteres';
  }

  if (!values.birthDate) {
    errors.birthDate = 'Informe a data de nascimento';
  } else {
    const birth = new Date(values.birthDate);
    const today = new Date();
    const minDate = new Date('1900-01-01');
    if (Number.isNaN(birth.getTime()) || birth < minDate) {
      errors.birthDate = 'Informe uma data de nascimento válida (a partir de 1900)';
    } else if (birth > today) {
      errors.birthDate = 'A data de nascimento não pode ser futura';
    }
  }

  if (!values.email.trim()) {
    errors.email = 'Informe seu e-mail';
  } else if (!EMAIL_REGEX.test(values.email.trim())) {
    errors.email = 'Informe um e-mail em formato válido (ex.: nome@empresa.com)';
  }

  if (!values.password) {
    errors.password = 'Informe uma senha';
  } else if (values.password.length < 8 || values.password.length > 72) {
    errors.password = 'A senha deve ter entre 8 e 72 caracteres';
  }

  if (!values.confirm) {
    errors.confirm = 'Confirme sua senha';
  } else if (values.confirm !== values.password) {
    errors.confirm = 'As senhas não conferem';
  }

  if (!acceptedTerms) {
    errors.terms = 'Aceite as políticas e os termos para continuar';
  }

  return errors;
}

export function validateAssetForm(values: AssetFormValues): AssetFormErrors {
  const errors: AssetFormErrors = {};
  const tag = values.tag.trim().toUpperCase();
  const name = values.name.trim();
  const department = values.department.trim();
  const responsible = values.responsible.trim();
  const notes = values.notes.trim();

  if (!tag) {
    errors.tag = 'A tag do ativo é obrigatória';
  } else if (tag.length < 3 || tag.length > 30) {
    errors.tag = 'A tag deve ter entre 3 e 30 caracteres';
  } else if (!ASSET_TAG_REGEX.test(tag)) {
    errors.tag = 'Formato inválido: use letras, números e hífen (ex.: SRV-001)';
  }

  if (!name) {
    errors.name = 'O nome do ativo é obrigatório';
  } else if (name.length < 3 || name.length > 60) {
    errors.name = 'O nome deve ter entre 3 e 60 caracteres';
  }

  if (!VALID_ASSET_TYPES.includes(values.type)) {
    errors.type = 'Selecione um tipo de ativo válido';
  }

  if (!department) {
    errors.department = 'O setor é obrigatório';
  } else if (department.length < 2 || department.length > 60) {
    errors.department = 'O setor deve ter entre 2 e 60 caracteres';
  }

  if (!responsible) {
    errors.responsible = 'O responsável é obrigatório';
  } else if (responsible.length < 2 || responsible.length > 60) {
    errors.responsible = 'O nome do responsável deve ter entre 2 e 60 caracteres';
  }

  if (notes.length > 255) {
    errors.notes = 'As observações devem ter no máximo 255 caracteres';
  }

  return errors;
}

export function validateTicketForm(values: TicketFormValues): TicketFormErrors {
  const errors: TicketFormErrors = {};
  const title = values.title.trim();
  const description = values.description.trim();

  if (!values.assetId) {
    errors.assetId = 'Selecione o ativo relacionado ao chamado';
  }

  if (!title) {
    errors.title = 'O título do chamado é obrigatório';
  } else if (title.length < 3 || title.length > 100) {
    errors.title = 'O título deve ter entre 3 e 100 caracteres';
  }

  if (!VALID_PRIORITIES.includes(values.priority)) {
    errors.priority = 'Selecione uma prioridade válida';
  }

  if (!description) {
    errors.description = 'A descrição do problema é obrigatória';
  } else if (description.length < 10 || description.length > 1000) {
    errors.description = 'A descrição deve ter entre 10 e 1000 caracteres';
  }

  return errors;
}

export function hasValidationErrors(errors: Record<string, string | undefined>): boolean {
  return Object.values(errors).some(Boolean);
}
