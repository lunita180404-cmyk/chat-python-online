// ======================================================================
// MOTOR PRINCIPAL DE WEBRTC Y SOCKETS
// ======================================================================

const socket = io(); // Conecta automáticamente con nuestro servidor Flask
let miNombreUsuario = "Anónimo"; 
let miStreamLocal; // Aquí se guarda nuestra cámara y micrófono
const conexionesP2P = {}; // Diccionario para guardar las conexiones directas con cada compañero
const nombresUsuarios = {}; 

//  STUN
// Es un servidor público de Google que nos ayuda a descubrir nuestra propia IP pública para poder conectar las cámaras P2P a través del firewall."
const rtcConfig = { 'iceServers': [{'urls': 'stun:stun.l.google.com:19302'}] };

const coloresAvatar = ['#e83e8c', '#28a745', '#ffc107', '#fd7e14', '#6f42c1', '#17a2b8', '#007acc'];

function generarAvatarHTML(nombre) {
    const letra = nombre.charAt(0).toUpperCase();
    const indiceColor = nombre.charCodeAt(0) % coloresAvatar.length; 
    return `<div class="circulo-letra" style="background-color: ${coloresAvatar[indiceColor]}">${letra}</div>`;
}

document.getElementById('inputNombreInicial').addEventListener("keypress", (e) => { if(e.key === "Enter") entrarSala(); });

function entrarSala() {
    const nombreIngresado = document.getElementById('inputNombreInicial').value.trim();
    if (nombreIngresado !== "") miNombreUsuario = nombreIngresado;

    document.getElementById('pantalla-login').style.display = 'none';
    document.getElementById('contenedor-principal').style.display = 'block';
    
    document.getElementById('mi-etiqueta').innerText = miNombreUsuario + " (Tú)";
    document.getElementById('mi-avatar-container').innerHTML = generarAvatarHTML(miNombreUsuario);

    document.getElementById('panel-chat-flotante').classList.remove('chat-oculto');

    iniciarWebRTC();
    socket.emit('enviar_mensaje', { usuario: "Sistema", texto: `👋 ${miNombreUsuario} ha entrado a la sala.` });
}

function toggleChat() {
    const chat = document.getElementById('panel-chat-flotante');
    const btn = document.getElementById('btnChatToggle');
    chat.classList.toggle('chat-oculto');
    
    if (chat.classList.contains('chat-oculto')) {
        btn.style.backgroundColor = "rgba(255,255,255,0.1)";
        btn.style.color = "white";
        btn.style.borderColor = "transparent";
    } else {
        btn.style.backgroundColor = "rgba(56, 189, 248, 0.2)";
        btn.style.color = "#38bdf8";
        btn.style.borderColor = "rgba(56,189,248,0.3)";
    }
}

// Algoritmo Inteligente Responsivo
function verificarLayout() {
    const areaVideo = document.getElementById('area-video');
    const cantidadCamaras = document.querySelectorAll('.video-wrapper').length;
    if (cantidadCamaras >= 5) {
        areaVideo.classList.add('vista-multitud');
    } else {
        areaVideo.classList.remove('vista-multitud');
    }
}

// ======================================================================
// CAPTURA DE HARDWARE (CÁMARA Y MICRÓFONO)
// ======================================================================
function iniciarWebRTC() {
    // Pide permiso al usuario para prender su cámara web y su micrófono
    navigator.mediaDevices.getUserMedia({ video: true, audio: true })
        .then(stream => {
            miStreamLocal = stream;
            document.getElementById('miVideo').srcObject = stream; // Pega el video en la pantalla
            socket.emit('unirse_sala'); // Le avisa a Flask que ya estamos listos para transmitir
            verificarLayout(); 
        }).catch(err => alert("No se pudo acceder a la cámara o no diste permiso."));
}

let micActivo = true;
function toggleMic() {
    if (miStreamLocal) {
        micActivo = !micActivo;
        // Apaga la pista de audio a nivel de hardware local
        miStreamLocal.getAudioTracks()[0].enabled = micActivo;
        
        const btn = document.getElementById('btnMic');
        if (micActivo) {
            btn.classList.remove('btn-apagado');
            btn.classList.add('btn-verde');
        } else {
            btn.classList.remove('btn-verde');
            btn.classList.add('btn-apagado');
        }
    }
}

let camActiva = true;
function toggleCam() {
    if (miStreamLocal) {
        camActiva = !camActiva;
        // Apaga la pista de video a nivel de hardware local
        miStreamLocal.getVideoTracks()[0].enabled = camActiva;
        
        //  Vuelve el video transparente para que se vea lo de atrás
        document.getElementById('miVideo').style.opacity = camActiva ? "1" : "0";
        
        const btn = document.getElementById('btnCam');
        if (camActiva) {
            btn.classList.remove('btn-apagado');
            btn.classList.add('btn-verde');
        } else {
            btn.classList.remove('btn-verde');
            btn.classList.add('btn-apagado');
        }
    }
}
function colgar() {
    if (miStreamLocal) miStreamLocal.getTracks().forEach(track => track.stop()); 
    socket.emit('enviar_mensaje', { usuario: "Sistema", texto: `🚪 ${miNombreUsuario} ha salido.` });
    setTimeout(() => { window.location.reload(); }, 500); 
}

// ======================================================================
// EL "APRETÓN DE MANOS" WEBRTC (P2P)
// Para conectar 2 compus directamente por internet, 
// se usa un protocolo de "Oferta" y "Respuesta".
// ======================================================================

// PASO 1: Entra alguien nuevo. Nosotros le creamos una "Oferta" de conexión.
socket.on('nuevo_usuario_conectado', async (idNuevoUsuario) => {
    const peerConnection = crearConexion(idNuevoUsuario);
    const oferta = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(oferta);
    socket.emit('webrtc_offer', { destino: idNuevoUsuario, oferta: oferta, remitente: socket.id, nombre: miNombreUsuario });
});

// PASO 2: El nuevo recibe nuestra "Oferta", la acepta y nos manda una "Respuesta".
socket.on('webrtc_offer', async (datos) => {
    actualizarDatosCompañero(datos.remitente, datos.nombre);
    const peerConnection = crearConexion(datos.remitente);
    await peerConnection.setRemoteDescription(new RTCSessionDescription(datos.oferta));
    const respuesta = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(respuesta);
    socket.emit('webrtc_answer', { destino: datos.remitente, respuesta: respuesta, remitente: socket.id, nombre: miNombreUsuario });
});

// PASO 3: Recibimos su "Respuesta" y la conexión P2P se establece.
socket.on('webrtc_answer', async (datos) => {
    actualizarDatosCompañero(datos.remitente, datos.nombre);
    await conexionesP2P[datos.remitente].setRemoteDescription(new RTCSessionDescription(datos.respuesta));
});

// Los "ICE Candidates" son paquetes de red buscando la ruta más rápida entre los 2 routers.
socket.on('webrtc_ice_candidate', async (datos) => {
    if (datos.candidato) { await conexionesP2P[datos.remitente].addIceCandidate(new RTCIceCandidate(datos.candidato)); }
});

function actualizarDatosCompañero(idUsuario, nombre) {
    nombresUsuarios[idUsuario] = nombre;
    const etiqueta = document.getElementById('etiqueta-' + idUsuario);
    const avatar = document.getElementById('avatar-' + idUsuario);
    if(etiqueta) etiqueta.innerText = nombre;
    if(avatar) avatar.innerHTML = generarAvatarHTML(nombre);
}

// Fábrica de conexiones (Se crea una por cada compañero en la sala)
const areaVideo = document.getElementById('area-video');
function crearConexion(idUsuario) {
    const pc = new RTCPeerConnection(rtcConfig);
    conexionesP2P[idUsuario] = pc;
    // Le metemos nuestra cámara y micrófono a la tubería
    miStreamLocal.getTracks().forEach(track => pc.addTrack(track, miStreamLocal));

    // Cuando llegan los datos de cámara/micrófono del compañero, los inyectamos en la pantalla
    pc.ontrack = (evento) => {
        if (!document.getElementById('wrapper-' + idUsuario)) {
            const nombreMostrar = nombresUsuarios[idUsuario] || "Conectando...";

            const wrapper = document.createElement('div');
            wrapper.className = 'video-wrapper';
            wrapper.id = 'wrapper-' + idUsuario;

            const avatar = document.createElement('div');
            avatar.className = 'avatar-placeholder';
            avatar.id = 'avatar-' + idUsuario;
            avatar.innerHTML = generarAvatarHTML(nombreMostrar);

            const nuevoVideo = document.createElement('video');
            nuevoVideo.id = idUsuario;
            nuevoVideo.autoplay = true;
            nuevoVideo.srcObject = evento.streams[0]; // Aquí entra el video del compañero

            const etiqueta = document.createElement('div');
            etiqueta.className = 'etiqueta-nombre';
            etiqueta.id = 'etiqueta-' + idUsuario;
            etiqueta.innerText = nombreMostrar;

            wrapper.appendChild(avatar);
            wrapper.appendChild(nuevoVideo);
            wrapper.appendChild(etiqueta);
            areaVideo.appendChild(wrapper);

            verificarLayout(); // Reacomoda los videos si hay muchos en la sala

            // Si el compañero apaga su cámara, ocultamos su video para que se vea su avatar
            const videoTrack = evento.streams[0].getVideoTracks()[0];
            if(videoTrack) {
                videoTrack.onmute = () => { nuevoVideo.style.opacity = '0'; };
                videoTrack.onunmute = () => { nuevoVideo.style.opacity = '1'; };
            }
        }
    };

    pc.onicecandidate = (evento) => {
        if (evento.candidate) socket.emit('webrtc_ice_candidate', { destino: idUsuario, candidato: evento.candidate, remitente: socket.id });
    };

    // Si el compañero cierra la pestaña o se le va el internet, lo borramos de la pantalla
    pc.oniceconnectionstatechange = () => {
        if(pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
            const videoPerdido = document.getElementById('wrapper-' + idUsuario);
            if(videoPerdido) {
                videoPerdido.remove();
                verificarLayout(); 
            }
        }
    };
    return pc;
}

// ======================================================================
// LÓGICA DEL CHAT Y EMOJIS (Por WebSockets / Socket.IO)
// ======================================================================
const chatBox = document.getElementById('chat-box');
const mensajeInput = document.getElementById('mensajeInput');
const panelEmojis = document.getElementById('panel-emojis');

const listaEmojis = "😀 😃 😄 😁 😆 😅 😂 🤣 🥲 ☺️ 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😝 😜 🤪 🤨 🧐 🤓 😎 🥸 🤩 🥳 😏 😒 😞 😔 😟 🙁 ☹️ 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤬 🤯 😳 🥵 🥶 😱 😰 😥 😓 🤗 🤔 🤭 🤫 🤥 😶 😐 😑 😬 🙄 😯 😦 😧 😮 😲 🥱 😴 🤤 😪 😵 🤐 🥴 🤢 🤮 🤧 😷 🤒 🤕 🤑 🤠 😈 👿 👹 👺 🤡 👋 🤚 🖐️ ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 🖕 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💅 🤳 💪 ❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 🔥 ✨ 🌟 💫 💥 💢 💦 💧 💤 🕳️ 🎉 🎊 🎈 🎂 🎀 🎁 🏆 🥇 🥈 🥉";

listaEmojis.split(" ").forEach(em => {
    if(em.trim() !== "") {
        const span = document.createElement('span');
        span.className = 'emoji-item';
        span.innerText = em;
        span.onclick = () => { mensajeInput.value += em; panelEmojis.style.display = 'none'; mensajeInput.focus(); };
        panelEmojis.appendChild(span);
    }
});

function toggleEmojiPicker() { panelEmojis.style.display = panelEmojis.style.display === 'grid' ? 'none' : 'grid'; }

// Recibe la historia vieja de MongoDB cuando entras
socket.on('historial_mensajes', function(mensajesViejos) {
    mensajesViejos.forEach(datos => agregarMensajeAlChat(datos.usuario, datos.texto));
    chatBox.scrollTop = chatBox.scrollHeight;
});

// Recibe un mensaje nuevo en tiempo real
socket.on('nuevo_mensaje', function(datos) {
    agregarMensajeAlChat(datos.usuario, datos.texto);
    chatBox.scrollTop = chatBox.scrollHeight; 
});

function agregarMensajeAlChat(usuario, texto) {
    const div = document.createElement('div');
    div.className = 'mensaje';
    if(usuario === "Sistema") {
        div.innerHTML = `<span style="color: #9aa0a6; font-style: italic; font-size: 13px;">${texto}</span>`;
    } else {
        div.innerHTML = `<span class="nombre">${usuario}:</span> <span style="color: #e8eaed;">${texto}</span>`;
    }
    chatBox.appendChild(div);
}

function enviarMensaje() {
    const texto = mensajeInput.value.trim();
    if (texto !== "") {
        socket.emit('enviar_mensaje', { usuario: miNombreUsuario, texto: texto });
        mensajeInput.value = ''; panelEmojis.style.display = 'none'; mensajeInput.focus();
    }
}
mensajeInput.addEventListener("keypress", (e) => { if(e.key === "Enter") enviarMensaje(); });