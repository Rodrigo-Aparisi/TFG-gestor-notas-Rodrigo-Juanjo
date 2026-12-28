import { attachments, attachmentMessage } from '../services/attachments';
import { PrivateImage } from '../components/PrivateImage';
import React, { useState, useEffect, useRef, startTransition } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useLogout } from '../hooks/useLogout';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import PasswordStrengthIndicator from '../components/Auth/PasswordStrengthIndicator';
import { AccountDeletion } from '../components/AccountDeletion';
import { NotesExport } from '../components/NotesExport';
import { NotesImport } from '../components/NotesImport';
import { Passkeys } from '../components/Passkeys';
import { SecondStep } from '../components/SecondStep';
import { ReadKeys } from '../components/ReadKeys';
import { FieldError } from '../components/FieldError';
import { accountService } from '../services/accountService';
import { CODE_MESSAGES, FieldsError } from '../utils/errorMessages';
import { AiOutlineEye, AiOutlineEyeInvisible, AiOutlineMail, AiOutlineUser } from 'react-icons/ai';
import '../styles/settings.css';
import { useProfileImage } from '../hooks/useProfileImage';
import { tokenStore, isSessionClosedError } from '../services/tokenStore';
import { closeSession, sessionVersion } from '../services/sessionLifecycle';

/** En el orden en que se ven: el primero con error recibe el foco. */
const accountFields = [
  'username',
  'email',
  'currentPassword',
  'newPassword',
  'confirmNewPassword',
] as const;
type AccountField = (typeof accountFields)[number];

const fieldError = (field: AccountField, text: string) => new FieldsError(text, { [field]: text });

const Settings = () => {
  const navigate = useNavigate();
  const logout = useLogout();
  const { user, logout: authLogout, updateUserProfile } = useAuth();

  const { profileImageUrl, imageLoaded, imageError, setImageError, refreshProfileImage } =
    useProfileImage();

  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // Cambia al editar, cancelar o salir: la respuesta de un guardado anterior ya no marca campos.
  const formRevision = useRef(0);
  // Datos escritos desde el último envío o cancelación: un guardado anterior no los pisa.
  const editedFields = useRef(new Set<string>());
  useEffect(
    () => () => {
      formRevision.current += 1;
    },
    []
  );
  const errorProps = (field: AccountField) => ({
    'aria-invalid': !!fieldErrors[field],
    'aria-describedby': fieldErrors[field] ? `account-${field}-error` : undefined,
  });

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('image', file);
    try {
      setIsUploadingImage(true);
      const image = await accountService.updateUserProfileImage(formData);
      updateUserProfile({
        profile_image: image.url,
        profile_attachment: image,
      });
      refreshProfileImage(image.url);
      showMessage('Imagen de perfil actualizada correctamente', 'success');
    } catch (error) {
      if (isSessionClosedError(error)) return;
      showMessage(attachmentMessage(error), 'error');
      setImageError(true);
    } finally {
      setIsUploadingImage(false);
      event.target.value = '';
    }
  };
  const removeProfileImage = async () => {
    const id = user?.profile_attachment?.id;
    if (!id) return;
    try {
      await attachments.remove({ kind: 'profile' }, id);
      updateUserProfile({ profile_image: '', profile_attachment: null });
      refreshProfileImage('');
      showMessage('Imagen eliminada', 'success');
    } catch (e) {
      if (isSessionClosedError(e)) return;
      showMessage(attachmentMessage(e), 'error');
    }
  };

  // Sin definir mientras no se sepa si el servidor tiene passkeys
  const [passkeyCount, setPasskeyCount] = useState<number>();

  // Menú lateral y tabs
  const subMenus: Record<string, { key: string; label: string }[]> = {
    cuenta: [
      { key: 'informacion', label: 'Información de la cuenta' },
      { key: 'email', label: 'Email' },
      { key: 'contrasena', label: 'Contraseña' },
      ...(passkeyCount === undefined ? [] : [{ key: 'acceso', label: 'Acceso' }]),
      { key: 'notas', label: 'Tus notas' },
      { key: 'importar', label: 'Traer notas' },
      { key: 'asistente', label: 'Conectar otros programas' },
      { key: 'eliminar', label: 'Eliminar cuenta' },
    ],
  };

  // La sección que se está leyendo: la marca el menú al pulsar y al pasar la página.
  const [activeSection, setActiveSection] = useState<string>('cuenta-informacion');
  const menuRef = useRef<HTMLElement>(null);
  const chosenUntil = useRef(0);

  const [isEditing, setIsEditing] = useState<boolean>(false);
  const formRef = useRef<HTMLFormElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const [loading, setLoading] = useState<boolean>(false);

  const [showPasswords, setShowPasswords] = useState<{
    currentPassword: boolean;
    newPassword: boolean;
    confirmNewPassword: boolean;
  }>({
    currentPassword: false,
    newPassword: false,
    confirmNewPassword: false,
  });

  const [userData, setUserData] = useState<{
    username: string;
    email: string;
    currentPassword: string;
    newPassword: string;
    confirmNewPassword: string;
  }>({
    username: user?.username || '',
    email: user?.email || '',
    currentPassword: '',
    newPassword: '',
    confirmNewPassword: '',
  });

  const passkeysWarning = isEditing && !!userData.newPassword && !!passkeyCount;

  const userId = user?.id;
  useEffect(() => {
    if (!userId) navigate('/login');
  }, [userId, navigate]);

  const menu = [
    ...subMenus.cuenta.map(item => ({ id: `cuenta-${item.key}`, label: item.label })),
    { id: 'privacidad-section', label: 'Privacidad' },
  ];
  const menuIds = menu.map(item => item.id).join(' ');

  const scrollToSection = (id: string) => {
    // La elegida manda mientras la página llega: al final de la página no cabe arriba y se marcaría la última.
    chosenUntil.current = Date.now() + 1000;
    setActiveSection(id);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  // Al pasar la página, el menú marca la sección que queda arriba (la última, al llegar al final).
  useEffect(() => {
    const ids = menuIds.split(' ');
    let frame = 0;
    const mark = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const page = menuRef.current?.parentElement;
        if (!page || Date.now() < chosenUntil.current) return;
        const end = page.getBoundingClientRect().bottom <= window.innerHeight + 4;
        const seen = ids.filter(id => {
          const top = document.getElementById(id)?.getBoundingClientRect().top;
          return top !== undefined && (end || top <= 160);
        });
        if (seen.length) setActiveSection(seen[seen.length - 1]);
      });
    };
    // Si la persona mueve la página por su cuenta, la sección elegida deja de mandar.
    const free = () => {
      chosenUntil.current = 0;
    };
    const moves = ['wheel', 'touchmove', 'keydown'] as const;
    window.addEventListener('scroll', mark, { capture: true, passive: true });
    moves.forEach(name => window.addEventListener(name, free, { passive: true }));
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', mark, { capture: true });
      moves.forEach(name => window.removeEventListener(name, free));
    };
  }, [menuIds]);

  // En el teléfono el menú es una tira: la sección marcada se trae a la vista sin mover la página.
  useEffect(() => {
    const strip = menuRef.current;
    const chosen = strip?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!strip || !chosen || strip.scrollWidth <= strip.clientWidth) return;
    strip.scrollLeft = chosen.offsetLeft - (strip.clientWidth - chosen.offsetWidth) / 2;
  }, [activeSection]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    formRevision.current += 1;
    editedFields.current.add(name);
    setFieldErrors(prev => ({
      ...prev,
      [name]: '',
      // "No coinciden" depende de las dos: al cambiar la nueva deja de ser cierto.
      ...(name === 'newPassword' ? { confirmNewPassword: '' } : {}),
    }));
    setUserData({ ...userData, [name]: value });
  };

  const startEditing = () => {
    // El botón pulsado desaparece: el foco pasa al primer dato que se puede cambiar.
    flushSync(() => setIsEditing(true));
    document.getElementById('account-username')?.focus();
  };

  const stopEditing = () => {
    // Si el foco se queda sin sitio, vuelve a "Editar datos" sin mover la página.
    const active = document.activeElement;
    const lost = active === document.body || Boolean(formRef.current?.contains(active));
    flushSync(() => {
      setIsEditing(false);
      setShowPasswords({ currentPassword: false, newPassword: false, confirmNewPassword: false });
    });
    if (lost) editButtonRef.current?.focus({ preventScroll: true });
  };

  const showMessage = (text: string, type: 'success' | 'error') => {
    if (type === 'success') {
      toast.success(text);
    } else {
      toast.error(text);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const savingEpoch = tokenStore.epoch();
    const savingVersion = sessionVersion();
    const currentSave = () =>
      savingEpoch === tokenStore.epoch() && savingVersion === sessionVersion();
    const savingRevision = formRevision.current;
    editedFields.current.clear();
    setLoading(true);
    setFieldErrors({});
    try {
      // El formulario lleva noValidate: el aviso nativo salía también al pasar el ratón.
      if (!userData.username.trim()) throw fieldError('username', 'Escribe tu nombre de usuario');
      if (!userData.email.trim()) throw fieldError('email', 'Escribe tu email');
      if (!userData.currentPassword) {
        throw fieldError(
          'currentPassword',
          'Debes introducir tu contraseña actual para realizar cambios'
        );
      }

      if (userData.confirmNewPassword && !userData.newPassword) {
        throw fieldError('newPassword', 'Escribe también la nueva contraseña');
      }

      if (userData.newPassword && userData.newPassword !== userData.confirmNewPassword) {
        throw fieldError('confirmNewPassword', 'Las contraseñas nuevas no coinciden');
      }

      if (userData.newPassword && userData.newPassword === userData.currentPassword) {
        throw fieldError('newPassword', CODE_MESSAGES.PASSWORD_UNCHANGED);
      }

      // El esquema .strict() del backend rechaza confirmNewPassword (solo se valida aquí)
      // y un newPassword vacío: se envía únicamente si se ha escrito.
      const response = await accountService.updateUser({
        username: userData.username,
        email: userData.email,
        currentPassword: userData.currentPassword,
        ...(userData.newPassword ? { newPassword: userData.newPassword } : {}),
      });

      if (!currentSave()) return;
      if (response.reloginRequired === true) {
        // El cierre local es síncrono; React publica sesión y ruta en la misma transición.
        startTransition(() => {
          closeSession();
          navigate('/login', {
            replace: true,
            state: {
              message: 'Contraseña actualizada. Inicia sesión de nuevo.',
            },
          });
        });
        return;
      }
      if (response.user) {
        const requiresRelogin = userData.email !== user?.email || userData.newPassword;

        if (requiresRelogin) {
          showMessage(
            'Datos actualizados correctamente. Por seguridad, deberás iniciar sesión nuevamente.',
            'success'
          );
          await authLogout({ preserveDrafts: true }); // antes de navegar: si no, Login aún ve la sesión
          navigate('/login', { replace: true });
        } else {
          // Llevar el usuario guardado a la sesión (y su copia en localStorage): si no, al
          // recargar se ve el nombre antiguo y el siguiente guardado lo vuelve a escribir.
          updateUserProfile(response.user);
          showMessage('Datos actualizados correctamente', 'success');
          if (savingRevision === formRevision.current) {
            setUserData(prev => ({
              ...prev,
              currentPassword: '',
              newPassword: '',
              confirmNewPassword: '',
            }));
            stopEditing();
          } else {
            // Se ha seguido escribiendo o se ha cancelado: lo que no se ha tocado se pone al día
            const { username, email } = response.user;
            setUserData(prev => ({
              ...prev,
              username: editedFields.current.has('username') ? prev.username : username,
              email: editedFields.current.has('email') ? prev.email : email,
            }));
          }
        }
      }
    } catch (error: unknown) {
      if (!currentSave() || isSessionClosedError(error)) return;
      const errorMessage = error instanceof Error ? error.message : 'Error al actualizar los datos';
      const fields =
        error instanceof FieldsError && savingRevision === formRevision.current ? error.fields : {};
      const first = accountFields.find(field => fields[field]);
      // El error se dice una vez: junto a su campo o, si no tiene, en un aviso.
      if (first) {
        flushSync(() => setFieldErrors(fields));
        document.getElementById(`account-${first}`)?.focus();
      } else {
        showMessage(errorMessage, 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="settings-page">
      <h1 className="sr-only">Mi cuenta</h1>
      <div className="settings-container">
        <nav className="settings-sidebar" aria-label="Secciones de tu cuenta" ref={menuRef}>
          {menu.map(item => (
            <button
              key={item.id}
              type="button"
              className={`settings-menu-button ${activeSection === item.id ? 'active' : ''}`}
              aria-current={activeSection === item.id ? 'true' : undefined}
              onClick={() => scrollToSection(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="settings-sections">
          <section id="cuenta-section">
            <div className="section-header">
              <h2>Cuenta</h2>
              {!isEditing && (
                <button
                  ref={editButtonRef}
                  type="button"
                  onClick={startEditing}
                  className="edit-button"
                >
                  Editar datos
                </button>
              )}
            </div>
            <div className="profile-section">
              <span>Imagen de perfil</span>
              <div className="profile-image-container">
                {profileImageUrl && !imageError ? (
                  <PrivateImage
                    src={profileImageUrl}
                    alt="Perfil"
                    className={`profile-image ${imageLoaded ? 'loaded' : ''}`}
                  />
                ) : (
                  <AiOutlineUser size={50} />
                )}
              </div>
              {user?.profile_attachment && (
                <button
                  type="button"
                  onClick={() => void removeProfileImage()}
                  disabled={isUploadingImage}
                >
                  Quitar imagen de perfil
                </button>
              )}

              <div className="image-upload-container">
                <input
                  type="file"
                  id="profile-image-input"
                  accept="image/*"
                  onChange={handleImageUpload}
                  style={{ display: 'none' }}
                />
                <button
                  type="button"
                  className="upload-image-button"
                  onClick={() => document.getElementById('profile-image-input')?.click()}
                  disabled={isUploadingImage}
                >
                  {isUploadingImage ? 'Subiendo...' : 'Seleccionar imagen'}
                </button>
              </div>
            </div>

            <form ref={formRef} onSubmit={handleSubmit} noValidate>
              <div id="cuenta-informacion" className="account-section">
                <h3>Información de la cuenta</h3>
                <div className="form-group">
                  <label htmlFor="account-username">Nombre de usuario</label>
                  <div className="input-container">
                    <input
                      type="text"
                      id="account-username"
                      name="username"
                      value={userData.username}
                      {...errorProps('username')}
                      onChange={handleChange}
                      disabled={!isEditing}
                      required
                    />
                    <span className="account-icon">
                      <AiOutlineUser />
                    </span>
                  </div>
                  <FieldError id="account-username-error" text={fieldErrors.username} />
                </div>
              </div>

              <div id="cuenta-email" className="account-section">
                <h3>Email</h3>
                <div className="form-group">
                  <label htmlFor="account-email">Email</label>
                  <div className="input-container">
                    <input
                      type="email"
                      id="account-email"
                      name="email"
                      value={userData.email}
                      {...errorProps('email')}
                      onChange={handleChange}
                      disabled={!isEditing}
                      required
                    />
                    <span className="account-icon">
                      <AiOutlineMail />
                    </span>
                  </div>
                  <FieldError id="account-email-error" text={fieldErrors.email} />
                  {isEditing && userData.email !== user?.email && (
                    <small className="warning-text">
                      Cambiar el email requerirá volver a iniciar sesión
                    </small>
                  )}
                </div>
              </div>

              {/* Sección de Contraseña – campos deshabilitados hasta pulsar "Editar datos" */}
              <div id="cuenta-contrasena" className="account-section">
                <h3>Contraseña</h3>
                <div className="password-container">
                  {/* Contraseña actual – Ocupa toda la fila */}
                  <div className="form-group password-full">
                    <label htmlFor="account-currentPassword">Contraseña actual</label>
                    <div className="password-input-container">
                      <input
                        type={showPasswords.currentPassword ? 'text' : 'password'}
                        id="account-currentPassword"
                        name="currentPassword"
                        value={userData.currentPassword}
                        {...errorProps('currentPassword')}
                        onChange={handleChange}
                        disabled={!isEditing}
                        required
                      />
                      <button
                        type="button"
                        className="password-toggle"
                        onClick={() =>
                          setShowPasswords(prev => ({
                            ...prev,
                            currentPassword: !prev.currentPassword,
                          }))
                        }
                        aria-label={
                          showPasswords.currentPassword
                            ? 'Ocultar contraseña'
                            : 'Mostrar contraseña'
                        }
                        aria-pressed={showPasswords.currentPassword}
                      >
                        {showPasswords.currentPassword ? (
                          <AiOutlineEyeInvisible />
                        ) : (
                          <AiOutlineEye />
                        )}
                      </button>
                    </div>
                    <FieldError
                      id="account-currentPassword-error"
                      text={fieldErrors.currentPassword}
                    />
                  </div>

                  {/* Nueva contraseña – Columna izquierda */}
                  <div className="form-group password-left">
                    <label htmlFor="account-newPassword">Nueva contraseña (opcional)</label>
                    <div className="password-input-container">
                      <input
                        type={showPasswords.newPassword ? 'text' : 'password'}
                        id="account-newPassword"
                        name="newPassword"
                        value={userData.newPassword}
                        {...errorProps('newPassword')}
                        {...(passkeysWarning && {
                          'aria-describedby': `${fieldErrors.newPassword ? 'account-newPassword-error ' : ''}account-passkeys-warning`,
                        })}
                        onChange={handleChange}
                        disabled={!isEditing}
                      />
                      <button
                        type="button"
                        className="password-toggle"
                        onClick={() =>
                          setShowPasswords(prev => ({
                            ...prev,
                            newPassword: !prev.newPassword,
                          }))
                        }
                        aria-label={
                          showPasswords.newPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
                        }
                        aria-pressed={showPasswords.newPassword}
                      >
                        {showPasswords.newPassword ? <AiOutlineEyeInvisible /> : <AiOutlineEye />}
                      </button>
                    </div>
                    <FieldError id="account-newPassword-error" text={fieldErrors.newPassword} />
                    {passkeysWarning && (
                      <small id="account-passkeys-warning" className="warning-text">
                        Al cambiar la contraseña se quitarán tus passkeys
                      </small>
                    )}
                    <PasswordStrengthIndicator
                      password={userData.newPassword}
                      show={userData.newPassword.length > 0}
                    />
                  </div>

                  {/* Confirmar nueva contraseña – Columna derecha */}
                  <div className="form-group password-right">
                    <label htmlFor="account-confirmNewPassword">Confirmar nueva contraseña</label>
                    <div className="password-input-container">
                      <input
                        type={showPasswords.confirmNewPassword ? 'text' : 'password'}
                        id="account-confirmNewPassword"
                        name="confirmNewPassword"
                        value={userData.confirmNewPassword}
                        {...errorProps('confirmNewPassword')}
                        onChange={handleChange}
                        disabled={!isEditing}
                      />
                      <button
                        type="button"
                        className="password-toggle"
                        onClick={() =>
                          setShowPasswords(prev => ({
                            ...prev,
                            confirmNewPassword: !prev.confirmNewPassword,
                          }))
                        }
                        aria-label={
                          showPasswords.confirmNewPassword
                            ? 'Ocultar contraseña'
                            : 'Mostrar contraseña'
                        }
                        aria-pressed={showPasswords.confirmNewPassword}
                      >
                        {showPasswords.confirmNewPassword ? (
                          <AiOutlineEyeInvisible />
                        ) : (
                          <AiOutlineEye />
                        )}
                      </button>
                    </div>
                    <FieldError
                      id="account-confirmNewPassword-error"
                      text={fieldErrors.confirmNewPassword}
                    />
                  </div>
                </div>
              </div>
              {/* Fin sección Contraseña */}

              {isEditing && (
                <div className="button-group">
                  <button type="submit" disabled={loading} className="save-button btn-primary">
                    {loading ? 'Guardando...' : 'Guardar cambios'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      formRevision.current += 1;
                      editedFields.current.clear();
                      setFieldErrors({});
                      setUserData({
                        username: user?.username || '',
                        email: user?.email || '',
                        currentPassword: '',
                        newPassword: '',
                        confirmNewPassword: '',
                      });
                      stopEditing();
                    }}
                    className="cancel-button"
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </form>

            {user && <Passkeys key={user.id} onCount={setPasskeyCount} />}
            {user && <SecondStep key={`paso-${user.id}`} />}

            <div id="cuenta-notas" className="account-section">
              <NotesExport />
            </div>

            <div id="cuenta-importar" className="account-section">
              {user && <NotesImport key={user.id} />}
            </div>

            <div id="cuenta-asistente" className="account-section">
              {user && <ReadKeys key={user.id} />}
            </div>

            {/* Sección para eliminar la cuenta */}
            <div id="cuenta-eliminar" className="account-section delete-account-section">
              {user && (
                <AccountDeletion
                  key={user.id}
                  userId={user.id}
                  onDeleted={async () => {
                    await authLogout({ discardDrafts: true });
                    navigate('/login', {
                      replace: true,
                      state: { message: 'Tu cuenta se ha eliminado.' },
                    });
                  }}
                />
              )}
            </div>
            <div className="settings-logout">
              <button type="button" onClick={() => void logout()}>
                Cerrar sesión
              </button>
            </div>
          </section>

          <section id="privacidad-section">
            <h2>Privacidad</h2>
            <div className="privacy-content">
              <h3>Aviso de Privacidad</h3>
              <div className="privacy-text">
                <p>Al utilizar Olympus Scribe, usted acepta los siguientes términos:</p>

                <ol className="privacy-list">
                  <li>
                    <strong>Datos personales:</strong> Los datos personales y contenidos almacenados
                    (notas, recordatorios y otra información) son responsabilidad exclusiva del
                    usuario.
                  </li>
                  <li>
                    <strong>Recopilación de información:</strong> La Aplicación recopila únicamente
                    la información necesaria para proporcionar sus servicios, incluyendo correo
                    electrónico y credenciales de acceso.
                  </li>
                  <li>
                    <strong>Seguridad de la cuenta:</strong> El usuario es responsable de mantener
                    la confidencialidad de su contraseña y cuenta.
                  </li>
                  <li>
                    <strong>Procesamiento de datos:</strong> Sus notas y datos se utilizan
                    exclusivamente para mejorar su experiencia personal y no se comparten con otros
                    usuarios ni se utilizan para entrenar modelos generales.
                  </li>
                  <li>
                    <strong>Almacenamiento de datos:</strong> Sus notas se almacenan en servidores
                    seguros y puede solicitar la eliminación completa de su información en cualquier
                    momento.
                  </li>
                  <li>
                    <strong>Modificaciones:</strong> Nos reservamos el derecho de modificar este
                    aviso de privacidad en cualquier momento, notificando los cambios a través de la
                    aplicación.
                  </li>
                  <li>
                    <strong>Aceptación:</strong> Al utilizar la Aplicación, el usuario reconoce
                    haber leído y aceptado estos términos.
                  </li>
                </ol>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default Settings;
