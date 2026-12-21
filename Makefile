include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-arpsend
PKG_VERSION:=1.2.0
PKG_RELEASE:=1
PKG_LICENSE:=GPL-2.0-only

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-arpsend
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=LuCI ARP reply sender and IPv4 scanner
  DEPENDS:=+luci-base +rpcd-mod-file +arp-scan +arp-scan-database
endef

define Package/luci-app-arpsend/description
  LuCI application to send crafted ARP replies on a chosen interface
  (spoof / ban mode) and to ARP-scan the IPv4 subnet of that interface.
  All ARP operations are performed with arp-scan.
endef

define Build/Compile
endef

define Package/luci-app-arpsend/install
	$(INSTALL_DIR) $(1)/usr/sbin
	$(INSTALL_BIN) ./root/usr/sbin/arpsend $(1)/usr/sbin/arpsend
	$(INSTALL_DIR) $(1)/usr/share/luci/menu.d
	$(INSTALL_DATA) ./root/usr/share/luci/menu.d/luci-app-arpsend.json $(1)/usr/share/luci/menu.d/
	$(INSTALL_DIR) $(1)/usr/share/rpcd/acl.d
	$(INSTALL_DATA) ./root/usr/share/rpcd/acl.d/luci-app-arpsend.json $(1)/usr/share/rpcd/acl.d/
	$(INSTALL_DIR) $(1)/www/luci-static/resources/view/arpsend
	$(INSTALL_DATA) ./htdocs/luci-static/resources/view/arpsend/main.js $(1)/www/luci-static/resources/view/arpsend/
endef

define Package/luci-app-arpsend/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	rm -f /tmp/luci-indexcache*
	rm -rf /tmp/luci-modulecache 2>/dev/null
}
exit 0
endef

define Package/luci-app-arpsend/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	[ -x /usr/sbin/arpsend ] && /usr/sbin/arpsend stop >/dev/null 2>&1
	rm -f /tmp/arpsend.pid /tmp/arpsend.log
}
exit 0
endef

$(eval $(call BuildPackage,luci-app-arpsend))
