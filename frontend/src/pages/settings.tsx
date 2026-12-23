import { attachments, attachmentMessage } from '../services/attachments';
import { PrivateImage } from '../components/PrivateImage';
import React, { useState, useEffect, useCallback, useRef, startTransition } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useLogout } from '../hooks/useLogout';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { useSettings } from '../contexts/SettingsContext';
import PasswordStrengthIndicator from '../components/Auth/PasswordStrengthIndicator';
import { AccountDeletion } from '../components/AccountDeletion';
import { FieldError } from '../components/FieldError';
import { accountService } from '../services/accountService';
import { FieldsError } from '../utils/errorMessages';
import themeService from '../services/themeService';
import { SettingsState } from '../contexts/SettingsContext';
import themeConfig from '../config/themeConfig.json';
import { AiOutlineEye, AiOutlineEyeInvisible, AiOutlineMail, AiOutlineUser } from 'react-icons/ai';
import '../styles/settings.css';
import { useProfileImage } from '../hooks/useProfileImage';
import { tokenStore, isSessionClosedError } from '../services/tokenStore';
import { closeSession, sessionVersion } from '../services/sessionLifecycle';

type ThemeType = keyof typeof themeConfig.themes;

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
  const { updateSettings } = useSettings();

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

  // Menú lateral y tabs
  const subMenus: Record<string, { key: string; label: string }[]> = {
    cuenta: [
      { key: 'informacion', label: 'Información de la cuenta' },
      { key: 'email', label: 'Email' },
      { key: 'contrasena', label: 'Contraseña' },
      { key: 'eliminar', label: 'Eliminar cuenta' },
    ],
  };

  const [activeMainTab, setActiveMainTab] = useState<string>('cuenta');
  const [activeSubTab, setActiveSubTab] = useState<string>('informacion');
  const [expandedMenu, setExpandedMenu] = useState<string | null>('cuenta');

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

  // Los efectos de carga dependen del id, no del objeto user: updateUserProfile crea un
  // objeto nuevo (p. ej. al subir la imagen) y no debe volver a pedir la configuración.
  const userId = user?.id;

  // Carga y aplica la configuración del tema desde la BBDD
  const loadTheme = useCallback(async () => {
    try {
      if (userId) {
        const savedTheme = localStorage.getItem('userTheme') as ThemeType;
        if (savedTheme && savedTheme in themeConfig.themes) {
          themeService.setTheme(savedTheme);
        }

        const userSettings = await accountService.getUserSettings(userId);
        const initialTheme = (userSettings?.theme as ThemeType) || 'dark';

        if (initialTheme in themeConfig.themes) {
          themeService.setTheme(initialTheme);
          localStorage.setItem('userTheme', initialTheme);
        }
      } else {
        const defaultTheme: ThemeType = 'dark';
        themeService.setTheme(defaultTheme);
        localStorage.setItem('userTheme', defaultTheme);
      }
    } catch {
      console.error('Error al cargar configuración:');
      const defaultTheme: ThemeType = 'dark';
      themeService.setTheme(defaultTheme);
      localStorage.setItem('userTheme', defaultTheme);
    }
  }, [userId]);

  // Efecto para inicializar configuraciones
  useEffect(() => {
    const initializeSettings = async () => {
      if (!userId) {
        navigate('/login');
        return;
      }
      try {
        // Cargar tema
        await loadTheme();

        // Cargar configuraciones
        const savedSettings = localStorage.getItem('userSettings');
        if (savedSettings) {
          const parsedSettings = JSON.parse(savedSettings) as SettingsState;
          updateSettings(parsedSettings);
        } else if (userId) {
          const userSettings = await accountService.getUserSettings(userId);
          if (userSettings) {
            const settingsToSave: SettingsState = {
              theme: userSettings.theme === 'light' ? 'light' : 'dark',
              defaultPage: ['notes', 'calendar', 'home'].includes(
                userSettings.defaultPage as string
              )
                ? (userSettings.defaultPage as 'notes' | 'calendar' | 'home')
                : 'notes',
              defaultNoteSort: ['date', 'title', 'lastModified'].includes(
                userSettings.defaultNoteSort as string
              )
                ? (userSettings.defaultNoteSort as 'date' | 'title' | 'lastModified')
                : 'date',
              confirmDelete: Boolean(userSettings.confirmDelete),
            };
            updateSettings(settingsToSave);
            localStorage.setItem('userSettings', JSON.stringify(settingsToSave));
          }
        }
      } catch {
        console.error('Error initializing settings:');
      }
    };

    initializeSettings();
  }, [userId, navigate, loadTheme, updateSettings]);

  const handleMainTabClick = (tab: string) => {
    if (subMenus[tab]) {
      setExpandedMenu(expandedMenu === tab ? null : tab);
    } else {
      setExpandedMenu(null);
      scrollToSection(`${tab}-section`);
    }
    setActiveMainTab(tab);
  };

  const handleSubTabClick = (mainTab: string, subTab: string) => {
    setActiveSubTab(subTab);
    scrollToSection(`${mainTab}-${subTab}`);
  };

  const scrollToSection = (id: string) => {
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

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
      <h1 className="sr-only">Configuración</h1>
      <div className="settings-container">
        <div className="settings-sidebar">
          {[
            { key: 'cuenta', label: 'Cuenta' },
            { key: 'privacidad', label: 'Privacidad' },
          ].map(item => (
            <div key={item.key}>
              <button
                type="button"
                className={`sidebar-button ${
                  activeMainTab === item.key ? 'active' : ''
                } ${expandedMenu === item.key ? '' : 'collapsed'} ${
                  subMenus[item.key] ? '' : 'no-arrow'
                }`}
                onClick={() => handleMainTabClick(item.key)}
              >
                {item.label}
              </button>
              {expandedMenu === item.key && subMenus[item.key] && (
                <div className="submenu-container">
                  {subMenus[item.key].map(subitem => (
                    <button
                      key={subitem.key}
                      type="button"
                      className={`submenu-button ${activeSubTab === subitem.key ? 'active' : ''}`}
                      onClick={() => handleSubTabClick(item.key, subitem.key)}
                    >
                      {subitem.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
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
              <label>Imagen de perfil</label>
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
