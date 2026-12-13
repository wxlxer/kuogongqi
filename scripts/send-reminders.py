#!/usr/bin/env python3
"""扩弓记邮件提醒：拉取今天的待发列表 → QQ 邮箱 SMTP 发送 → 回写已发送状态。

环境变量：
  SMTP_USER / SMTP_PASS  发件 QQ 邮箱与授权码（GitHub Secrets）
  CRON_SECRET            与 EdgeOne 环境变量一致
  REMINDER_ORIGIN        默认 https://wangsihan.top
  TEST_MODE=true         只发一封测试邮件，不读提醒数据
  TEST_TO                测试邮件收件人（TEST_MODE 下必填）
"""
import json
import os
import smtplib
import ssl
import sys
import urllib.request
from email.message import EmailMessage
from email.utils import formataddr

BASE = os.environ.get("REMINDER_ORIGIN", "https://wangsihan.top").rstrip("/")
SMTP_HOST = "smtp.qq.com"
SMTP_PORT = 465


def api(path, payload):
    request = urllib.request.Request(
        BASE + path,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "content-type": "application/json",
            "x-cron-secret": os.environ["CRON_SECRET"],
        },
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.loads(response.read().decode("utf-8"))


def send_mail(user, password, to, subject, text):
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = formataddr(("扩弓记提醒", user))
    message["To"] = to
    message.set_content(text)
    context = ssl.create_default_context()
    with smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, timeout=30, context=context) as smtp:
        smtp.login(user, password)
        smtp.send_message(message)


def main():
    user = os.environ["SMTP_USER"]
    password = os.environ["SMTP_PASS"]

    if (os.environ.get("TEST_MODE") or "").lower() in {"1", "true", "yes"}:
        to = (os.environ.get("TEST_TO") or "").strip()
        if not to:
            print("TEST_MODE 需要在 TEST_TO 里指定收件人")
            return 1
        send_mail(
            user,
            password,
            to,
            "扩弓记 · 邮件提醒测试",
            "这是一封测试邮件：邮件提醒通道正常。\n\n到期当天早上 9 点会收到上颌 / 下颌该加几格，以及临近的复诊时间。",
        )
        print(f"测试邮件已发送到 {to}")
        return 0

    result = api("/api/reminders/run", {})
    pending = result.get("pending") or []
    print(f"{result.get('date')} 待发送 {len(pending)} 封，跳过 {result.get('skipped', 0)}")
    if not pending:
        return 0

    failed = 0
    sent = []
    for item in pending:
        try:
            send_mail(user, password, item["to"], item["subject"], item["text"])
        except Exception as error:  # noqa: BLE001 - 单个收件人失败不阻断其他收件人
            failed += 1
            print(f"发送失败 {item['id']}: {type(error).__name__}: {error}")
            continue
        print(f"已发送 {item['id']} -> {item['to']}")
        sent.append({"id": item["id"], "day": item["day"], "cycle": item["cycle"]})

    if sent:
        ack = api("/api/reminders/ack", {"sent": sent})
        print(f"已回写 {ack.get('acked', 0)} 条")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
