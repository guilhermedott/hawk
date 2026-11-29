'use client';

import { Package, Plus, Search, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { DataPageState } from '@/components/dashboard/DataPageState';
import { useDashboardData } from '@/components/dashboard/useDashboardData';
import { api, ApiError } from '@/lib/api';
import { assetStatusLabel, assetTypeLabel, type Asset } from '@/lib/dashboard-types';
import {
  hasValidationErrors,
  validateAssetForm,
  type AssetFormErrors,
  type AssetFormValues,
} from '@/lib/validators';

const blankForm: AssetFormValues = {
  tag: '',
  name: '',
  type: 'computer',
  department: '',
  responsible: '',
  notes: '',
};

export default function InventarioPage() {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<AssetFormValues>(blankForm);
  const [fieldErrors, setFieldErrors] = useState<AssetFormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [actionError, setActionError] = useState('');
  const [success, setSuccess] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | Asset['status']>('all');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [assetToDelete, setAssetToDelete] = useState<Asset | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(() => api<Asset[]>('/assets'), []);
  const { data, loading, error, reload } = useDashboardData(loadData);

  const assets = useMemo(
    () =>
      (data ?? [])
        .filter((asset) => statusFilter === 'all' || asset.status === statusFilter)
        .filter((asset) =>
          `${asset.tag} ${asset.name} ${asset.department} ${asset.responsible} ${asset.ip}`
            .toLowerCase()
            .includes(query.toLowerCase()),
        ),
    [data, query, statusFilter],
  );

  useEffect(() => {
    if (!showForm && !assetToDelete) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [showForm, assetToDelete]);

  async function createAsset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validateAssetForm(form);
    setFieldErrors(validation);
    setFormError('');
    setActionError('');
    setSuccess('');

    if (hasValidationErrors(validation)) {
      return;
    }

    setSubmitting(true);
    try {
      await api<Asset>('/assets', {
        method: 'POST',
        body: {
          tag: form.tag.trim().toUpperCase(),
          name: form.name.trim(),
          type: form.type,
          department: form.department.trim(),
          responsible: form.responsible.trim(),
          notes: form.notes.trim() || undefined,
        },
      });
      setForm(blankForm);
      setFieldErrors({});
      setShowForm(false);
      setSuccess('Ativo cadastrado com sucesso.');
      await reload();
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.messages.join(', ') : 'Não foi possível cadastrar o ativo.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function changeAssetStatus(asset: Asset, newStatus: Asset['status']) {
    if (asset.status === newStatus) return;
    setUpdatingId(asset.id);
    setActionError('');
    setSuccess('');
    try {
      await api<Asset>(`/assets/${asset.id}`, {
        method: 'PATCH',
        body: { status: newStatus },
      });
      setSuccess(`Status do ativo ${asset.tag} atualizado para ${assetStatusLabel(newStatus)}.`);
      await reload();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.messages.join(', ')
          : 'Não foi possível atualizar o status do ativo.',
      );
    } finally {
      setUpdatingId(null);
    }
  }

  async function confirmDeleteAsset() {
    if (!assetToDelete) return;
    setDeleting(true);
    setActionError('');
    setSuccess('');
    try {
      await api(`/assets/${assetToDelete.id}`, { method: 'DELETE' });
      const removedTag = assetToDelete.tag;
      setAssetToDelete(null);
      setSuccess(`Ativo ${removedTag} excluído com sucesso.`);
      await reload();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.messages.join(', ') : 'Não foi possível excluir o ativo.',
      );
      setAssetToDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="data-page">
      <DataPageState loading={loading && !data} error={error && !data ? error : ''} retry={reload} />
      {error && data && (
        <div className="dashboard-refresh-error" role="status">
          <span>{error}</span>
          <button className="text-action" type="button" onClick={() => void reload()}>
            Tentar novamente
          </button>
        </div>
      )}
      {actionError && (
        <div className="dashboard-refresh-error" role="alert">
          <span>{actionError}</span>
        </div>
      )}
      {data && (
        <>
          <section className="page-stat-grid three-stats">
            <article className="page-stat-card">
              <span className="page-stat-icon blue">
                <Package size={17} />
              </span>
              <div>
                <strong>{data.length}</strong>
                <span>Total de ativos</span>
              </div>
            </article>
            <article className="page-stat-card">
              <span className="page-stat-icon green">
                <span className="status-dot" />
              </span>
              <div>
                <strong>{data.filter((asset) => asset.status === 'online').length}</strong>
                <span>Online</span>
              </div>
            </article>
            <article className="page-stat-card">
              <span className="page-stat-icon red">
                <span className="status-dot" />
              </span>
              <div>
                <strong>{data.filter((asset) => asset.status === 'offline').length}</strong>
                <span>Offline</span>
              </div>
            </article>
          </section>
          {success && (
            <div className="success-message" role="status">
              {success}
            </div>
          )}
          <section className="panel data-panel">
            <div className="panel-heading">
              <div>
                <h2>Itens do inventário</h2>
                <p>
                  {assets.length} de {data.length} ativos cadastrados
                </p>
              </div>
              <div className="data-filters">
                <label className="search-field">
                  <Search size={14} />
                  <input
                    aria-label="Buscar inventário"
                    placeholder="Buscar por tag, nome, setor, responsável ou IP"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
                <select
                  className="data-select"
                  aria-label="Filtrar por status do ativo"
                  value={statusFilter}
                  onChange={(event) =>
                    setStatusFilter(event.target.value as 'all' | Asset['status'])
                  }
                >
                  <option value="all">Todos os status</option>
                  <option value="online">Online</option>
                  <option value="offline">Offline</option>
                  <option value="maintenance">Manutenção</option>
                </select>
                <button
                  className="text-action"
                  type="button"
                  onClick={() => {
                    setForm(blankForm);
                    setFieldErrors({});
                    setFormError('');
                    setShowForm(true);
                  }}
                >
                  <Plus size={14} /> Novo item
                </button>
              </div>
            </div>
            <div className="data-table-wrap">
              <table className="data-table inventory-table">
                <thead>
                  <tr>
                    <th>Tag / Ativo</th>
                    <th>Tipo</th>
                    <th>Setor</th>
                    <th>Responsável</th>
                    <th>IP</th>
                    <th>Status</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {assets.map((asset) => (
                    <tr key={asset.id}>
                      <td>
                        <strong>{asset.tag}</strong>
                        <span className="table-secondary">{asset.name}</span>
                      </td>
                      <td>{assetTypeLabel(asset.type)}</td>
                      <td>{asset.department}</td>
                      <td>{asset.responsible}</td>
                      <td>{asset.ip}</td>
                      <td>
                        <select
                          className="status-select-inline"
                          aria-label={`Alterar status de ${asset.tag}`}
                          value={asset.status}
                          disabled={updatingId === asset.id}
                          onChange={(event) =>
                            void changeAssetStatus(asset, event.target.value as Asset['status'])
                          }
                        >
                          <option value="online">{assetStatusLabel('online')}</option>
                          <option value="offline">{assetStatusLabel('offline')}</option>
                          <option value="maintenance">{assetStatusLabel('maintenance')}</option>
                        </select>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="row-delete-btn"
                          aria-label={`Excluir ativo ${asset.tag}`}
                          title="Excluir ativo"
                          disabled={deleting}
                          onClick={() => setAssetToDelete(asset)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {assets.length === 0 && (
                    <tr>
                      <td colSpan={7} className="table-empty">
                        Nenhum ativo encontrado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {showForm && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !submitting) setShowForm(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !submitting) setShowForm(false);
          }}
        >
          <section
            className="panel asset-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="asset-modal-title"
          >
            <div className="panel-heading">
              <div>
                <h2 id="asset-modal-title">Cadastrar ativo</h2>
                <p>Preencha os dados para adicionar ao inventário.</p>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Fechar formulário"
                disabled={submitting}
                onClick={() => setShowForm(false)}
              >
                <X size={17} />
              </button>
            </div>
            <form className="asset-form" onSubmit={createAsset} noValidate>
              {formError && (
                <div className="form-error" role="alert">
                  {formError}
                </div>
              )}
              <label>
                Tag do ativo *
                <input
                  autoFocus
                  className={fieldErrors.tag ? 'input-invalid' : ''}
                  placeholder="Ex.: SRV-001"
                  value={form.tag}
                  onChange={(event) =>
                    setForm({ ...form, tag: event.target.value.toUpperCase() })
                  }
                />
                {fieldErrors.tag && <span className="field-error">{fieldErrors.tag}</span>}
              </label>
              <label>
                Nome do ativo *
                <input
                  className={fieldErrors.name ? 'input-invalid' : ''}
                  placeholder="Ex.: Servidor principal"
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                />
                {fieldErrors.name && <span className="field-error">{fieldErrors.name}</span>}
              </label>
              <label>
                Tipo *
                <select
                  className={fieldErrors.type ? 'input-invalid' : ''}
                  value={form.type}
                  onChange={(event) =>
                    setForm({ ...form, type: event.target.value as Asset['type'] })
                  }
                >
                  <option value="computer">Computador</option>
                  <option value="notebook">Notebook</option>
                  <option value="server">Servidor</option>
                  <option value="switch">Switch</option>
                </select>
                {fieldErrors.type && <span className="field-error">{fieldErrors.type}</span>}
              </label>
              <label>
                Setor *
                <input
                  className={fieldErrors.department ? 'input-invalid' : ''}
                  placeholder="Ex.: Tecnologia"
                  value={form.department}
                  onChange={(event) => setForm({ ...form, department: event.target.value })}
                />
                {fieldErrors.department && (
                  <span className="field-error">{fieldErrors.department}</span>
                )}
              </label>
              <label>
                Responsável *
                <input
                  className={fieldErrors.responsible ? 'input-invalid' : ''}
                  placeholder="Nome do responsável"
                  value={form.responsible}
                  onChange={(event) => setForm({ ...form, responsible: event.target.value })}
                />
                {fieldErrors.responsible && (
                  <span className="field-error">{fieldErrors.responsible}</span>
                )}
              </label>
              <label className="asset-notes-field">
                <span>
                  Observações <span className="optional-label">(Opcional, máx. 255 caracteres)</span>
                </span>
                <textarea
                  className={fieldErrors.notes ? 'input-invalid' : ''}
                  rows={3}
                  placeholder="Informações adicionais sobre o equipamento"
                  value={form.notes}
                  onChange={(event) => setForm({ ...form, notes: event.target.value })}
                />
                {fieldErrors.notes && <span className="field-error">{fieldErrors.notes}</span>}
              </label>
              <div className="asset-modal-actions">
                <button
                  className="modal-cancel"
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowForm(false)}
                >
                  Cancelar
                </button>
                <button className="text-action submit-asset" type="submit" disabled={submitting}>
                  <Plus size={14} />
                  {submitting ? 'Cadastrando...' : 'Cadastrar ativo'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {assetToDelete && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deleting) setAssetToDelete(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !deleting) setAssetToDelete(null);
          }}
        >
          <section
            className="panel asset-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-asset-title"
          >
            <div className="panel-heading">
              <div>
                <h2 id="delete-asset-title">Confirmar exclusão de ativo</h2>
                <p>Esta ação removerá o equipamento e os chamados vinculados a ele.</p>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Fechar confirmação"
                disabled={deleting}
                onClick={() => setAssetToDelete(null)}
              >
                <X size={17} />
              </button>
            </div>
            <p className="confirm-copy">
              Tem certeza que deseja excluir o ativo <strong>{assetToDelete.tag}</strong> (
              <strong>{assetToDelete.name}</strong>)?
            </p>
            <div className="asset-modal-actions">
              <button
                className="modal-cancel"
                type="button"
                disabled={deleting}
                onClick={() => setAssetToDelete(null)}
              >
                Cancelar
              </button>
              <button
                className="danger-action"
                type="button"
                disabled={deleting}
                onClick={() => void confirmDeleteAsset()}
              >
                <Trash2 size={14} />
                {deleting ? 'Excluindo...' : 'Confirmar exclusão'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
