import React from 'react';
import { FaCheck } from 'react-icons/fa';
import { useNavigate } from 'react-router-dom';
import { useInstall } from '../components/Phone/Install';
import { installApp } from '../services/installApp';
import '../styles/phone.css';

/** Cómo guardar algo en la bandeja desde este aparato, según lo que su sistema permite. */
const QuickCapture: React.FC = () => {
  const navigate = useNavigate();
  const { installed, install, dialog } = useInstall();
  // Safari no deja que una web salga en Compartir ni que su icono tenga accesos.
  const apple = installApp.way() === 'apple';
  const inside = apple || !installed;

  return (
    <div className="phone-page">
      <h1>Captura rápida</h1>
      <div className="phone-group">
        {apple ? (
          <div className="phone-row">
            <span>
              Copia y pega
              <small>
                Copia el texto o el enlace, abre la bandeja y toca Pegar. En iPhone una web no puede
                salir en Compartir.
              </small>
            </span>
            <button type="button" onClick={() => navigate('/notes?group=inbox')}>
              Ver la bandeja
            </button>
          </div>
        ) : installed ? (
          <div className="phone-row">
            <FaCheck aria-hidden />
            <span>
              Olympus sale en Compartir
              <small>Desde que la instalaste. No hay que hacer nada.</small>
            </span>
          </div>
        ) : (
          <div className="phone-row">
            <span>
              Compartir con Olympus
              <small>
                Instálala en tu móvil Android y saldrá en Compartir de las demás apps, para guardar
                enlaces, textos y fotos.
              </small>
            </span>
            <button type="button" onClick={() => void install()}>
              Instalar
            </button>
          </div>
        )}
        <div className="phone-row">
          <span>
            Nota rápida
            <small>
              {inside
                ? 'Escribe y sal. Se guarda sola en la bandeja.'
                : 'Mantén pulsado el icono de Olympus. Puedes arrastrarla a la pantalla de inicio.'}
            </small>
          </span>
          {inside && (
            <button type="button" onClick={() => navigate('/quick')}>
              Escribir
            </button>
          )}
        </div>
      </div>
      {!inside && (
        <p className="phone-note">
          Si no sale en Compartir, abre Olympus desde su icono una vez y vuelve a probar.
        </p>
      )}
      <p className="phone-note">
        La bandeja es la misma en el ordenador. Nada caduca ni se borra solo.
      </p>
      {dialog}
    </div>
  );
};

export default QuickCapture;
