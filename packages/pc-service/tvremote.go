package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/binary"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"io"
	"math/big"
	"net"
	"regexp"
	"strings"
	"time"
)

// Google TV's remote protocol v2, only what opens Finder on a TV where it is
// closed (#4937): the setup with the code the TV shows, and one link. The
// Finder app does the same on a phone (WholeTvPairing.kt, WholeTvSocket.kt).
// Ported from androidtvremote2 0.3.3 (Apache-2.0, see NOTICE): protobuf
// messages, each after its length, over TLS with a certificate on both sides.

var (
	// errOtherTV: the certificate is not the one seen in the setup.
	errOtherTV = errors.New("another certificate")
	// errRefused: the TV does not know this computer.
	errRefused = errors.New("the TV refused this computer")
	// errNoLinks: the TV has the service and opens no link by it.
	errNoLinks = errors.New("the TV takes no links")
	// errWrongCode is told here, without the TV: its code stays on the screen.
	errWrongCode = errors.New("wrong code")
	errSetup     = errors.New("the TV did not go on with the setup")
)

// tvAnswerTime: each step is answered by the TV itself, not by who holds its
// remote. A variable for the tests alone.
var tvAnswerTime = 10 * time.Second

const (
	tvConnectTime = 4 * time.Second
	// tvLinger is how long the connection stays after the link went.
	tvLinger = 3 * time.Second
	// longestTVMessage: a longer one is no message of the protocol.
	longestTVMessage = 1 << 20
)

// The fields of polo.proto (the setup) and remotemessage.proto.
const (
	fieldVersion           = 1
	fieldStatus            = 2
	fieldPairingRequest    = 10
	fieldPairingRequestAck = 11
	fieldOptions           = 20
	fieldConfiguration     = 30
	fieldConfigurationAck  = 31
	fieldSecret            = 40
	fieldSecretAck         = 41
	statusOK               = 200

	fieldConfigure    = 1
	fieldSetActive    = 2
	fieldPingRequest  = 8
	fieldPingResponse = 9
	fieldKeyInject    = 10
	fieldStart        = 40
	fieldOpenLink     = 90

	featurePing  = 1
	featureKey   = 2
	featurePower = 32
	featureLink  = 512

	// keyWakeUp turns a screen on and never off.
	keyWakeUp  = 224
	pressShort = 3
)

// finderApp is the release app. Its link is on the site's address, which
// Android verified, so no other app answers it.
const finderApp = "cloud.temestudo.finder"

var callCode = regexp.MustCompile(`^[A-Za-z0-9_-]{22}$`)

// finderLink is the only thing this computer ever opens on a TV: Finder, with
// the server's one-use code. A test build of the app takes it by a scheme of
// its own (TvCallActivity.kt).
func finderLink(app, code string) string {
	if app == finderApp {
		return DefaultOrigin + "/abrir-na-tv#" + code
	}
	return app + "://abrir-na-tv#" + code
}

// tvIdentity is this computer to one TV, which remembers the certificate.
type tvIdentity struct {
	Cert string `json:"cert"`
	Key  string `json:"key"`
}

func (i tvIdentity) certificate() (tls.Certificate, error) {
	return tls.X509KeyPair([]byte(i.Cert), []byte(i.Key))
}

func newTVIdentity() (tvIdentity, error) {
	// The code of the setup covers an RSA key: the protocol has no other.
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return tvIdentity{}, err
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 120))
	if err != nil {
		return tvIdentity{}, err
	}
	template := &x509.Certificate{
		SerialNumber: serial,
		Subject:      pkix.Name{CommonName: "atvremote"},
		// A TV that lost its clock still takes it.
		NotBefore: time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC),
		NotAfter:  time.Date(2099, 1, 1, 0, 0, 0, 0, time.UTC),
	}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		return tvIdentity{}, err
	}
	private, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return tvIdentity{}, err
	}
	return tvIdentity{
		Cert: string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})),
		Key:  string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private})),
	}, nil
}

// tvMessage writes the fields of one protobuf message.
type tvMessage []byte

func (m tvMessage) number(field, value int) tvMessage {
	m = binary.AppendUvarint(m, uint64(field)<<3)
	return binary.AppendUvarint(m, uint64(value))
}

func (m tvMessage) bytes(field int, value []byte) tvMessage {
	m = binary.AppendUvarint(m, uint64(field)<<3|2)
	m = binary.AppendUvarint(m, uint64(len(value)))
	return append(m, value...)
}

func (m tvMessage) text(field int, value string) tvMessage { return m.bytes(field, []byte(value)) }

// tvFields are those of a message the TV sent: a number or bytes. A field that
// came twice keeps the last, as protobuf says.
type tvFields struct {
	numbers map[int]uint64
	parts   map[int][]byte
}

func (f tvFields) has(field int) bool {
	_, number := f.numbers[field]
	_, part := f.parts[field]
	return number || part
}

func (f tvFields) message(field int) (tvFields, error) { return readFields(f.parts[field]) }

func readFields(b []byte) (tvFields, error) {
	f := tvFields{map[int]uint64{}, map[int][]byte{}}
	r := bytes.NewReader(b)
	for r.Len() > 0 {
		tag, err := binary.ReadUvarint(r)
		if err != nil {
			return f, err
		}
		field := int(tag >> 3)
		switch tag & 7 {
		case 0:
			if f.numbers[field], err = binary.ReadUvarint(r); err != nil {
				return f, err
			}
		case 1:
			_, err = io.CopyN(io.Discard, r, 8)
		case 2:
			f.parts[field], err = readPart(r)
		case 5:
			_, err = io.CopyN(io.Discard, r, 4)
		default:
			err = errors.New("unknown field type")
		}
		if err != nil {
			return f, err
		}
	}
	return f, nil
}

type byteReader interface {
	io.Reader
	io.ByteReader
}

func readPart(r byteReader) ([]byte, error) {
	size, err := binary.ReadUvarint(r)
	if err != nil {
		return nil, err
	}
	if size > longestTVMessage {
		return nil, errors.New("message too long")
	}
	b := make([]byte, size)
	_, err = io.ReadFull(r, b)
	return b, err
}

func readFrame(r byteReader) (tvFields, error) {
	b, err := readPart(r)
	if err != nil {
		return tvFields{}, err
	}
	return readFields(b)
}

// tvWire is a TLS connection to the TV, both sides with a certificate no
// authority signed.
type tvWire struct {
	conn *tls.Conn
	in   *bufio.Reader
	peer *x509.Certificate
	stop func() bool
}

func pinOf(raw []byte) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

// dialTV connects. With a pin, only the TV of the setup is trusted, and any
// other fails before a byte of the protocol leaves. Without one, in the setup,
// the code on the TV's screen proves it: the secret both sides compare covers
// both certificates.
func dialTV(ctx context.Context, identity tvIdentity, address, pin string) (*tvWire, error) {
	own, err := identity.certificate()
	if err != nil {
		return nil, err
	}
	dialer := net.Dialer{Timeout: tvConnectTime}
	plain, err := dialer.DialContext(ctx, "tcp", address)
	if err != nil {
		return nil, err
	}
	conn := tls.Client(plain, &tls.Config{
		// No authority signed it: VerifyConnection below is the check.
		InsecureSkipVerify: true,
		VerifyConnection: func(s tls.ConnectionState) error {
			if pin != "" && pinOf(s.PeerCertificates[0].Raw) != pin {
				return errOtherTV
			}
			return nil
		},
		// The authorities a TV asks for never name this one.
		GetClientCertificate: func(*tls.CertificateRequestInfo) (*tls.Certificate, error) { return &own, nil },
		MinVersion:           tls.VersionTLS12,
	})
	w := &tvWire{conn: conn, in: bufio.NewReader(conn)}
	// Whoever gives up ends the wait.
	w.stop = context.AfterFunc(ctx, func() { plain.Close() })
	_ = conn.SetDeadline(time.Now().Add(tvAnswerTime))
	if err := conn.HandshakeContext(ctx); err != nil {
		w.Close()
		return nil, refusal(err)
	}
	w.peer = conn.ConnectionState().PeerCertificates[0]
	return w, nil
}

// refusal tells a TV that said no to this computer's certificate from one that
// only went away.
func refusal(err error) error {
	var said *net.OpError
	if errors.As(err, &said) && said.Op == "remote error" {
		return errRefused
	}
	return err
}

func (w *tvWire) Close() {
	w.stop()
	w.conn.Close()
}

func (w *tvWire) read() (tvFields, error) {
	_ = w.conn.SetDeadline(time.Now().Add(tvAnswerTime))
	f, err := readFrame(w.in)
	return f, refusal(err)
}

// send writes the length and the message at once. The deadline starts anew: she
// may have read the code for long.
func (w *tvWire) send(m tvMessage) error {
	_ = w.conn.SetDeadline(time.Now().Add(tvAnswerTime))
	_, err := w.conn.Write(append(binary.AppendUvarint(nil, uint64(len(m))), m...))
	return err
}

// tvPairing is a setup whose code is on the TV's screen.
type tvPairing struct {
	wire *tvWire
	own  *x509.Certificate
	// Pin is the certificate the TV answers with from now on.
	Pin string
}

func setupMessage() tvMessage {
	return tvMessage{}.number(fieldVersion, 2).number(fieldStatus, statusOK)
}

// startPairing makes the TV show Google's code.
func startPairing(ctx context.Context, identity tvIdentity, address string) (*tvPairing, error) {
	pair, err := identity.certificate()
	if err != nil {
		return nil, err
	}
	own, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		return nil, err
	}
	wire, err := dialTV(ctx, identity, address, "")
	if err != nil {
		return nil, err
	}
	p := &tvPairing{wire: wire, own: own, Pin: pinOf(wire.peer.Raw)}
	const hexadecimal, length, input = 3, 6, 1
	encoding := tvMessage{}.number(1, hexadecimal).number(2, length)
	steps := []struct {
		say    tvMessage
		answer int
	}{
		{setupMessage().bytes(fieldPairingRequest, tvMessage{}.text(1, "atvremote").text(2, "Finder")), fieldPairingRequestAck},
		{setupMessage().bytes(fieldOptions, tvMessage{}.bytes(1, encoding).number(3, input)), fieldOptions},
		{setupMessage().bytes(fieldConfiguration, tvMessage{}.bytes(1, encoding).number(2, input)), fieldConfigurationAck},
	}
	for _, step := range steps {
		if err := p.ask(step.say, step.answer); err != nil {
			p.Close()
			return nil, err
		}
	}
	return p, nil
}

func (p *tvPairing) ask(say tvMessage, answer int) error {
	if err := p.wire.send(say); err != nil {
		return err
	}
	f, err := p.wire.read()
	if err != nil {
		return err
	}
	if f.numbers[fieldStatus] != statusOK || !f.has(answer) {
		return errSetup
	}
	return nil
}

// Finish proves the code was read on the TV. The secret is the digest of both
// certificates' keys and the code's last two bytes; its first byte is the
// code's first one.
func (p *tvPairing) Finish(code string) error {
	typed, err := hex.DecodeString(strings.ToLower(code))
	if err != nil || len(typed) != 3 {
		return errWrongCode
	}
	digest := sha256.New()
	for _, c := range []*x509.Certificate{p.own, p.wire.peer} {
		key, ok := c.PublicKey.(*rsa.PublicKey)
		if !ok {
			return errSetup
		}
		digest.Write(key.N.Bytes())
		digest.Write(big.NewInt(int64(key.E)).Bytes())
	}
	digest.Write(typed[1:])
	secret := digest.Sum(nil)
	if secret[0] != typed[0] {
		return errWrongCode
	}
	return p.ask(setupMessage().bytes(fieldSecret, tvMessage{}.bytes(1, secret)), fieldSecretAck)
}

func (p *tvPairing) Close() { p.wire.Close() }

// openLink opens the link on the TV that was set up, waking it first, and
// comes back once the TV has it.
func openLink(ctx context.Context, identity tvIdentity, pin, address, link string) error {
	wire, err := dialTV(ctx, identity, address, pin)
	if err != nil {
		return err
	}
	features := featurePing | featureKey | featurePower | featureLink
	for {
		m, err := wire.read()
		if err != nil {
			wire.Close()
			return err
		}
		started, err := wire.answer(m, &features, link)
		if err != nil {
			wire.Close()
			return err
		}
		if started {
			// Some TVs drop what they still read of a connection that closed, so it
			// outlives the page that asked.
			wire.stop()
			time.AfterFunc(tvLinger, wire.Close)
			return nil
		}
	}
}

func (w *tvWire) answer(m tvFields, features *int, link string) (started bool, err error) {
	switch {
	case m.has(fieldPingRequest):
		ping, err := m.message(fieldPingRequest)
		if err != nil {
			return false, err
		}
		return false, w.send(tvMessage{}.bytes(fieldPingResponse, tvMessage{}.number(1, int(ping.numbers[1]))))
	case m.has(fieldConfigure):
		offer, err := m.message(fieldConfigure)
		if err != nil {
			return false, err
		}
		*features &= int(offer.numbers[1])
		if *features&featureKey == 0 || *features&featureLink == 0 {
			return false, errNoLinks
		}
		self := tvMessage{}.number(3, 1).text(4, "1").text(5, "atvremote").text(6, "1.0.0")
		return false, w.send(tvMessage{}.bytes(fieldConfigure, tvMessage{}.number(1, *features).bytes(2, self)))
	case m.has(fieldSetActive):
		return false, w.send(tvMessage{}.bytes(fieldSetActive, tvMessage{}.number(1, *features)))
	case m.has(fieldStart):
		start, err := m.message(fieldStart)
		if err != nil {
			return false, err
		}
		if start.numbers[1] == 0 {
			if err := w.send(tvMessage{}.bytes(fieldKeyInject, tvMessage{}.number(1, keyWakeUp).number(2, pressShort))); err != nil {
				return false, err
			}
		}
		return true, w.send(tvMessage{}.bytes(fieldOpenLink, tvMessage{}.text(1, link)))
	}
	return false, nil
}
