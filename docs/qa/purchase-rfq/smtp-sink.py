import asyncio

rejected = set()

async def smtp(reader, writer):
    def respond(message):
        writer.write((message + '\r\n').encode())

    respond('220 localhost RFQ test inbox')
    recipient = None
    try:
        while line := await reader.readline():
            command = line.decode(errors='replace').strip()
            if command.upper().startswith(('EHLO', 'HELO')):
                respond('250 localhost')
            elif command.upper().startswith('MAIL FROM:'):
                respond('250 Sender OK')
            elif command.upper().startswith('RCPT TO:'):
                recipient = command.split(':', 1)[1].strip().strip('<>')
                if recipient == 'rfq-b@example.invalid' and recipient not in rejected:
                    rejected.add(recipient)
                    print('REJECTED', recipient, flush=True)
                    respond('550 Simulated first-attempt failure')
                elif recipient.endswith('@example.invalid'):
                    respond('250 Recipient OK')
                else:
                    respond('550 Only synthetic addresses allowed')
            elif command.upper() == 'DATA':
                respond('354 End with a dot')
                while (line := await reader.readline()) and line != b'.\r\n':
                    pass
                print('DELIVERED', recipient, flush=True)
                respond('250 Message accepted by test inbox')
            elif command.upper() == 'QUIT':
                respond('221 Goodbye')
                break
            else:
                respond('250 OK')
    finally:
        await writer.drain()
        writer.close()

async def main():
    server = await asyncio.start_server(smtp, '0.0.0.0', 2525)
    async with server:
        await server.serve_forever()

asyncio.run(main())